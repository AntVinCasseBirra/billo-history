const { pipeline } = require('stream/promises');

const schemas = require('../schema/history.schema');
const pool    = require('../pool');

const HISTORY_BATCH_SIZE = 500;

// Flood repeats the whole shop configuration in every receipt: these fields are not returned
const FLOOD_DEVICE_SUPERFLUOUS = ['placeData', 'companyData', 'settings'];

// Same for the catalog settings of each product. The price applied to the sale is in "price"
const FLOOD_PRODUCT_SUPERFLUOUS = [
    'prices',
    'placesAvailability',
    'placesAvailabilityConverted',
    'availability',
    'roomsSettings',
    'shippingInfo',
    'integrations',
    'colors',
    'printStations',
    'printStationsNoRooms'
];

/**
 * Remove the superfluous fields from a Flood receipt or document
 * @param {object} data 
 */
function removeSuperfluous(data){

    for(const field of FLOOD_DEVICE_SUPERFLUOUS){
        delete data?.device?.[field];
    }

    // Products are in "products" for receipts and in "records" for invoices and credit notes
    for(const list of [data?.products, data?.records]){
        if(!Array.isArray(list)){
            continue;
        }
        for(const product of list){
            for(const field of FLOOD_PRODUCT_SUPERFLUOUS){
                delete product?.[field];
            }
        }
    }

}

/**
 * Build the response JSON one record at a time, without keeping the batch in memory
 * @param {AsyncIterator} iterator Database rows
 * @param {IteratorResult} current First row, already read
 * @param {number} total Records in the whole period
 */
async function* toJson(iterator, current, total){

    let count   = 0;
    let lastId  = null;
    let hasMore = false;

    yield `{"total":${total},"data":[`;

    while(!current.done){

        const row = current.value;

        // Extra record: it only tells that there is another batch
        if(count === HISTORY_BATCH_SIZE){
            hasMore = true;
            break;
        }

        const data = JSON.parse(row.data);
        if(row.provider === 'flood'){
            removeSuperfluous(data);
        }

        yield (count > 0 ? ',' : '') + JSON.stringify(
            {
                id          : row.id,
                provider    : row.provider,
                period_date : row.period_date,
                data        : data
            }
        );

        count++;
        lastId  = row.id;
        current = await iterator.next();

    }

    yield `],"count":${count},"nextCursor":${hasMore ? lastId : null}}`;

}

/**
 * Get history by period, in batches of HISTORY_BATCH_SIZE records.
 * The response is streamed: rows are read from the database only as fast as the client receives them.
 * To read the next batch, pass the received nextCursor as cursor (null = no more records)
 * @param {import('express').Request} request 
 * @param {import('express').Response} response 
 */
async function getHistory(request, response){

    const schema = await schemas.getHistorySchema.safeParseAsync(request.query);
    if(!schema.success){
        response.status(400).json({ error: "Invalid parameters", details: schema.error.issues });
        return;
    }

    const { idCorporate, fromPeriod, toPeriod, cursor } = schema.data;

    let connection = null;
    let rows       = null;
    try{

        connection = await pool.getConnection();

        // Records in the whole period, so the client can show progress and remaining time
        const [{ total }] = await connection.query(
            `SELECT COUNT(*) AS total FROM \`${idCorporate}_history\` WHERE period_date BETWEEN ? AND ?`,
            [fromPeriod, toPeriod]
        );

        // The ids are selected first, so data is loaded only for the records of this batch.
        // One extra record tells whether there is another batch
        rows = connection.queryStream(
            {
                sql:
                    `SELECT h.id, h.provider, h.data, DATE_FORMAT(h.period_date, '%Y-%m-%d') AS period_date
                     FROM (
                        SELECT id
                        FROM \`${idCorporate}_history\`
                        WHERE period_date BETWEEN ? AND ? AND id > ?
                        ORDER BY id
                        LIMIT ?
                     ) AS batch
                     JOIN \`${idCorporate}_history\` AS h ON h.id = batch.id
                     ORDER BY batch.id`,
                // Keep data as text: it is parsed one record at a time while answering
                autoJsonMap: false
            },
            [fromPeriod, toPeriod, cursor, HISTORY_BATCH_SIZE + 1]
        );

        // An error after the client has left must not crash the process
        rows.on('error', () => {});

        // Read the first row before answering, so query errors still get a proper status
        const iterator = rows[Symbol.asyncIterator]();
        const first    = await iterator.next();

        response.type('json');
        await pipeline(toJson(iterator, first, total), response);

    }catch(e){
        // The client left: drop the database connection (the pool replaces it)
        // instead of keeping it busy to download the unread rows
        if(e.code === 'ERR_STREAM_PREMATURE_CLOSE'){
            connection.destroy();
            connection = null;
            return;
        }
        if(e.code === 'ER_NO_SUCH_TABLE'){
            response.status(404).json({ error: "History not found for this corporate" });
            return;
        }
        console.error("Error reading history", e);
        // If the response has already started, pipeline has closed it: the client sees it as interrupted
        if(!response.headersSent){
            response.status(500).json({ error: "Error reading history" });
        }
    }finally{
        if(connection){
            // Discard any unread row, otherwise the connection would stay blocked
            if(rows){
                rows.close();
            }
            await connection.release();
        }
    }

}

/**
 * Tell whether a group has historical data, and for which periods
 * @param {import('express').Request} request 
 * @param {import('express').Response} response 
 */
async function hasHistory(request, response){

    const schema = await schemas.hasHistorySchema.safeParseAsync(request.query);
    if(!schema.success){
        response.status(400).json({ error: "Invalid parameters", details: schema.error.issues });
        return;
    }

    try{

        const rows = await pool.query(
            `SELECT provider, range_period FROM history_group WHERE id_group = ? ORDER BY id`,
            [schema.data.idGroup]
        );

        response.json(
            {
                hasHistory : rows.length > 0,
                periods    : rows.map(
                    (row) => {
                        // range_period is saved as "from/to"
                        const [fromPeriod, toPeriod] = (row.range_period ?? '').split('/');
                        return {
                            provider   : row.provider,
                            fromPeriod : fromPeriod || null,
                            toPeriod   : toPeriod || null
                        };
                    }
                )
            }
        );

    }catch(e){
        console.error("Error checking history", e);
        response.status(500).json({ error: "Error checking history" });
    }

}

module.exports = { getHistory, hasHistory };
