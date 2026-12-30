# Integrazione dello storico Billo: istruzioni per l'AI

Questo file è pensato per un assistente AI che lavora sul codice dell'integratore. Contiene il contratto delle API, le regole da rispettare, il codice di riferimento e i test di accettazione.

## Obiettivo

Quando l'utente sceglie un periodo, l'applicazione deve:

1. chiedere a `hasHistory` quali periodi storici ha il gruppo;
2. per i giorni che cadono in un periodo `flood`, leggere i dati del gruppo Flood e i record storici;
3. per tutti gli altri giorni, usare il **flusso Billo già presente** nell'applicazione;
4. mostrare i dati a blocchi, senza mai bloccare l'interfaccia, con avanzamento e tempo residuo.

## Prima di scrivere codice

Individua nel progetto, e chiedi alla persona se non li trovi:

- la funzione che oggi legge i dati da Billo per un periodo (nel codice qui sotto è `loadFromBillo`);
- come si ricava l'ID del gruppo dell'utente collegato (`idGroup`);
- dove si salvano i segreti lato server (serve `HISTORY_API_KEY`);
- il componente che mostra la tabella e se supporta la virtualizzazione delle righe.

## Regole obbligatorie

1. La `x-api-key` sta **solo sul backend**. Il browser chiama il backend dell'integratore, mai `history.qfood.it`: la chiave darebbe accesso ai dati di tutti i gruppi e l'API non abilita CORS.
2. L'ID del gruppo si ricava dalla sessione dell'utente, non da un parametro inviato dal browser.
3. I blocchi si leggono in sequenza: ogni chiamata usa il `nextCursor` della precedente. Ci si ferma solo quando `nextCursor` è `null`.
4. Non calcolare i cursori e non dare per scontato che un blocco contenga 500 record.
5. Al cambio di periodo o all'uscita dalla pagina, annullare la lettura in corso (`AbortController`).
6. Non tenere in memoria i record completi: conservare solo i campi della tabella e rileggere il dettaglio quando serve.
7. Riprovare solo per errori di rete, timeout e 5xx, con lo **stesso cursor**. Mai per 400, 401 e 404.
8. Non registrare nei log i record: le fatture contengono dati personali dei clienti.

## API

Base URL: `https://history.qfood.it`. Tutte le chiamate sono `GET` con header `x-api-key`. Le date sono `YYYY-MM-DD`, estremi inclusi.

### 1. `GET /api/v1/hasHistory`

| Parametro | Tipo | Note |
|---|---|---|
| `idGroup` | intero | ID del gruppo |

```json
{
  "hasHistory": true,
  "periods": [
    { "provider": "flood", "fromPeriod": "2024-01-01", "toPeriod": "2026-12-11" }
  ]
}
```

- `provider` vale `flood` o `billo`. I periodi possono essere più di uno.
- Senza storico: `{ "hasHistory": false, "periods": [] }`, sempre con stato 200.
- Il periodo è quello dichiarato: i primi giorni possono non avere record.

### 2. `GET /api/v1/flood/getGroup`

Da chiamare solo se c'è almeno un tratto `flood`. Parametro: `idGroup`.

```json
{ "idGroup": 123, "group": { }, "companies": [ ], "stores": [ ] }
```

Serve a mostrare i nomi al posto degli ID contenuti nei record:

| Campo del record | Corrisponde a |
|---|---|
| `data.companyId` | `companies[]._id` |
| `data.placeId` | `stores[]._id` |
| `data.paymentTypeId` (può essere `null`) | `stores[].paymentTypes[].id` |

### 3. `GET /api/v1/getHistory`

| Parametro | Tipo | Note |
|---|---|---|
| `idCorporate` | stringa | stesso valore di `idGroup` |
| `fromPeriod`, `toPeriod` | data | estremi inclusi |
| `cursor` | intero | `0` o assente per il primo blocco, poi il `nextCursor` ricevuto |

```json
{
  "total": 1736,
  "data": [
    { "id": 1001, "provider": "flood", "period_date": "2025-03-01", "data": { } }
  ],
  "count": 500,
  "nextCursor": 1500
}
```

- `total`: record di tutto il periodo richiesto, uguale in ogni blocco.
- `count`: record in questo blocco (oggi al massimo 500).
- `nextCursor`: valore per il blocco successivo, `null` se è l'ultimo.
- `data[].data`: scontrino o documento Flood originale.
- I record sono ordinati per `id`, non per data. Per ordinare la tabella usare `data.date`.

### Errori

| Stato | Significato | Cosa fare |
|---|---|---|
| 400 | parametri non validi, dettaglio in `details` | correggere, non riprovare |
| 401 | `x-api-key` assente o errata | verificare la chiave, non riprovare |
| 404 | gruppo o storico inesistente | trattare come "nessun dato", non riprovare |
| 500, 502, 503, 504 | errore temporaneo | riprovare con lo stesso `cursor` |
| connessione interrotta o JSON troncato | errore a risposta già iniziata | riprovare con lo stesso `cursor` |

## Struttura dei record

Il tipo si riconosce così: `data.receiptType === "receipt"` è uno scontrino, altrimenti `data.type` vale `invoice` o `credit-note`.

| Dato | Scontrino | Fattura e nota di credito |
|---|---|---|
| Data e ora (UTC) | `date` | `date` |
| Totale | `finalTotalCheckout` | `total` |
| Imponibile | `finalTotalTaxable` | `totalTaxable` |
| IVA | `finalTotalTax` | `totalTax` |
| Prodotti | `products[]` | `records[]` |
| Pagamento | `cashAmount`, `electronicAmount`, `ticketsAmount`, `chequeAmount`, `unpaid` | - |
| Cliente | - | `counterpart` |
| Numero | - | `number`, `prefixSuffix` |

Per ogni prodotto: `name` (oggetto per lingua, es. `name.it`), `qt` (quantità venduta), `price.price` (netto), `price.taxed` (IVA inclusa), `price.tax`.

Attenzione a:

- **Scontrini annullati:** `fiscalState === "canceled"`. Di norma vanno esclusi dai totali; chiedere conferma alla persona.
- **Note di credito:** `total` è positivo, quindi va sottratto.
- **Fatture:** nello storico verificato non si riferiscono a scontrini già presenti, quindi si sommano agli scontrini.
- **Fuso orario:** `period_date` e i filtri usano il giorno UTC. Una vendita delle 00:30 in Italia appartiene al giorno UTC precedente.

## Interfaccia

| Momento | Cosa vede l'utente |
|---|---|
| Scelta del periodo | segnaposto della tabella, subito |
| Primo blocco (circa 1 secondo) | prime righe, già consultabili |
| Blocchi successivi | le righe si aggiungono, con "1.500 di 2.965, pochi secondi" |
| Fine | l'indicatore scompare, i totali diventano definitivi |

- Non mostrare un caricamento a tutto schermo e non bloccare filtri e scorrimento.
- Aggiungere le righe senza spostare la posizione di scorrimento.
- Disegnare solo le righe visibili (lista virtualizzata).
- Finché la lettura non è finita, indicare i totali come parziali.
- In caso di errore definitivo, mantenere le righe già caricate e proporre "Riprova".

### Tempi

Misurati il 29/12/2026 sul server di produzione con chiamate in sequenza da una connessione veloce. Sono indicativi.

| Periodo | Record | Blocchi | Tempo | Dati |
|---|---|---|---|---|
| 1 mese | 764 | 2 | 0,9 s | 6 MB |
| 3 mesi | 2.965 | 6 | 0,9 s | 22 MB |
| 12 mesi | 13.051 | 27 | 10 s | 142 MB |
| 3 anni | 24.573 | 50 | 21 s | 288 MB |

Regola pratica: fino a 1 secondo ogni 1.000 record. Su connessioni lente conta soprattutto il download: a 50 Mbit/s, 142 MB richiedono circa 23 secondi. Per ridurlo, applicare `toRow` sul backend e inviare al browser solo i campi della tabella.

Il tempo residuo mostrato all'utente **non** va preso da questa tabella: si calcola durante la lettura, con `(tempo trascorso / record caricati) * record mancanti`.

## Codice di riferimento

Provato contro l'API, anche con errori 503, blocchi troncati e annullamento a metà. Adattalo allo stile e al framework del progetto.

### Backend (Node 18+, Express 5)

`requireLogin` e `req.user.idGroup` sono da sostituire con l'autenticazione del progetto.

```js
// Backend dell'integratore (Node 18+, Express). Il browser chiama /api/storico/..., mai history.qfood.it
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const HISTORY_URL = 'https://history.qfood.it/api/v1';
const ALLOWED = new Set(['hasHistory', 'flood/getGroup', 'getHistory']);

app.get('/api/storico/*path', requireLogin, async (req, res) => {
    const path = req.params.path.join('/');
    if (!ALLOWED.has(path)) return res.sendStatus(404);

    // L'ID del gruppo arriva dalla sessione dell'utente, non dal browser
    const params = new URLSearchParams(req.query);
    params.delete('idGroup');
    params.delete('idCorporate');
    params.set(path === 'getHistory' ? 'idCorporate' : 'idGroup', req.user.idGroup);

    const abort = new AbortController();
    res.on('close', () => abort.abort());
    try {
        const upstream = await fetch(`${HISTORY_URL}/${path}?${params}`, {
            headers: { 'x-api-key': process.env.HISTORY_API_KEY },
            signal: abort.signal
        });
        res.status(upstream.status).type(upstream.headers.get('content-type') ?? 'json');
        await pipeline(Readable.fromWeb(upstream.body), res); // inoltra senza tenere il blocco in memoria
    } catch (e) {
        if (!res.headersSent && !res.destroyed) res.sendStatus(502);
    }
});
```

### Frontend

```js
const BASE = '/api/storico';      // il vostro backend, che aggiunge la x-api-key
const TIMEOUT_MS = 30_000;
const MAX_ATTEMPTS = 4;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// GET con timeout e nuovi tentativi. Ripetere è sicuro: stesso cursor = stesso blocco
async function apiGet(path, params, signal) {
    for (let attempt = 1; ; attempt++) {
        signal?.throwIfAborted();
        const timeout = AbortSignal.timeout(TIMEOUT_MS);
        try {
            const response = await fetch(`${BASE}/${path}?${new URLSearchParams(params)}`, {
                signal: signal ? AbortSignal.any([signal, timeout]) : timeout
            });
            if (response.ok) return await response.json(); // fallisce anche se il blocco arriva troncato
            const error = new Error(`Storico: HTTP ${response.status}`);
            error.status = response.status;
            throw error;
        } catch (error) {
            signal?.throwIfAborted();
            const permanent = error.status >= 400 && error.status < 500; // 400, 401, 404: inutile riprovare
            if (permanent || attempt === MAX_ATTEMPTS) throw error;
            await sleep(500 * 2 ** (attempt - 1)); // 0,5 s - 1 s - 2 s
        }
    }
}

const addDays = (day, n) => {
    const d = new Date(`${day}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
};

// Divide il periodo scelto in tratti "flood" (storico) e "billo" (flusso attuale)
export function splitPeriod(from, to, periods) {
    const flood = periods
        .filter((p) => p.provider === 'flood' && p.fromPeriod && p.toPeriod)
        .sort((a, b) => a.fromPeriod.localeCompare(b.fromPeriod));
    const segments = [];
    let day = from; // primo giorno non ancora assegnato
    for (const p of flood) {
        const start = p.fromPeriod > day ? p.fromPeriod : day;
        const end = p.toPeriod < to ? p.toPeriod : to;
        if (start > end) continue;
        if (day < start) segments.push({ source: 'billo', from: day, to: addDays(start, -1) });
        segments.push({ source: 'flood', from: start, to: end });
        day = addDays(end, 1);
    }
    if (day <= to) segments.push({ source: 'billo', from: day, to });
    return segments;
}

// Legge un tratto flood a blocchi. Mentre l'interfaccia mostra un blocco, il successivo è già in arrivo
export async function* readFloodHistory({ idGroup, from, to, signal }) {
    const load = (cursor) => {
        const page = apiGet('getHistory', { idCorporate: idGroup, fromPeriod: from, toPeriod: to, cursor }, signal);
        page.catch(() => {}); // l'errore viene gestito dall'await qui sotto
        return page;
    };
    const startedAt = performance.now();
    let loaded = 0;
    let next = load(0);
    while (next) {
        const page = await next;
        next = page.nextCursor === null ? null : load(page.nextCursor);
        loaded += page.count;
        const elapsed = performance.now() - startedAt;
        yield {
            records: page.data,
            loaded,
            total: page.total,
            remainingMs: loaded ? (elapsed / loaded) * Math.max(page.total - loaded, 0) : 0
        };
    }
}

// Solo i campi della tabella: tenere in memoria i record completi peserebbe centinaia di MB
export function toRow({ id, period_date, data }) {
    const receipt = data.receiptType === 'receipt';
    return {
        id,
        periodDate: period_date,
        date: data.date,
        type: receipt ? 'receipt' : data.type,              // receipt | invoice | credit-note
        total: receipt ? data.finalTotalCheckout : data.total,
        canceled: data.fiscalState === 'canceled'
    };
}

export function formatRemaining(ms) {
    const seconds = Math.ceil(ms / 5000) * 5; // a scatti di 5 s, così il numero non "balla"
    if (seconds <= 5) return 'pochi secondi';
    return seconds < 60 ? `circa ${seconds} secondi` : `circa ${Math.ceil(seconds / 60)} min`;
}

// Punto di ingresso: da chiamare quando l'utente sceglie il periodo
export async function loadPeriod({ idGroup, from, to, signal, loadFromBillo, ui }) {
    const { periods } = await apiGet('hasHistory', { idGroup }, signal);
    const segments = splitPeriod(from, to, periods);

    const billo = segments.filter((s) => s.source === 'billo');
    const flood = segments.filter((s) => s.source === 'flood');

    const tasks = billo.map((s) => loadFromBillo({ idGroup, from: s.from, to: s.to, signal }));
    if (flood.length > 0) {
        tasks.push(apiGet('flood/getGroup', { idGroup }, signal).then(ui.onGroup));
        tasks.push((async () => {
            for (const s of flood) {
                for await (const block of readFloodHistory({ idGroup, from: s.from, to: s.to, signal })) {
                    ui.onRows(block.records.map(toRow));
                    ui.onProgress({ ...block, records: undefined, label: formatRemaining(block.remainingMs) });
                }
            }
        })());
    }
    await Promise.all(tasks);
    ui.onDone();
}

// Dettaglio completo di una riga: un solo giorno, partendo dal record richiesto
export async function loadDetail({ idGroup, row, signal }) {
    const page = await apiGet('getHistory', {
        idCorporate: idGroup, fromPeriod: row.periodDate, toPeriod: row.periodDate, cursor: row.id - 1
    }, signal);
    return page.data.find((r) => r.id === row.id)?.data ?? null;
}
```

### Collegamento all'interfaccia

`table`, `progress`, `showError`, `groupNames` e `loadFromBillo` sono da sostituire con quelli del progetto.

```js
let current = null;

async function onPeriodChange(idGroup, from, to) {
    current?.abort();                       // annulla la lettura precedente
    const controller = current = new AbortController();
    table.clear();
    progress.start();                       // segnaposto, nessun blocco a tutto schermo
    try {
        await loadPeriod({
            idGroup, from, to, signal: controller.signal, loadFromBillo,
            ui: {
                onGroup: (group) => groupNames.set(group),
                onRows: (rows) => table.append(rows),
                onProgress: ({ loaded, total, label }) =>
                    progress.update(loaded / total, `${loaded} di ${total}, ${label}`),
                onDone: () => progress.hide()
            }
        });
    } catch (error) {
        if (controller.signal.aborted) return; // l'utente ha cambiato periodo
        showError('Caricamento interrotto', () => onPeriodChange(idGroup, from, to));
    }
}
```

`loadFromBillo({ idGroup, from, to, signal })` legge i dati dal flusso Billo attuale e aggiunge le proprie righe alla tabella.

## Test di accettazione

- [ ] Gruppo senza storico: nessuna chiamata a `getGroup` e `getHistory`, dati letti da Billo.
- [ ] Periodo tutto dentro lo storico Flood: nessuna chiamata a Billo.
- [ ] Periodo a cavallo della fine dello storico: i giorni fino a `toPeriod` da Flood, i successivi da Billo, nessun giorno doppio o mancante.
- [ ] A fine lettura le righe Flood sono pari a `total`, senza `id` ripetuti.
- [ ] Periodo Flood senza record (`total: 0`): messaggio "nessun dato", nessun errore.
- [ ] Le prime righe compaiono prima della fine della lettura, e tabella e filtri restano utilizzabili.
- [ ] Cambio di periodo durante la lettura: le chiamate precedenti si fermano e le loro righe non compaiono.
- [ ] Errore 503 su un blocco: nuovo tentativo con lo stesso `cursor`, nessuna riga persa o doppia.
- [ ] La `x-api-key` non compare nel codice del browser né nella scheda Rete.
- [ ] Un utente non può leggere i dati di un altro gruppo modificando la richiesta.
