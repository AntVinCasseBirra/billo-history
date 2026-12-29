const schemas = require('../schema/flood.schema');
const helper  = require('../helper');
const pool    = require('../pool');

// Flood includes API keys and passwords (payments, cash machines...): they must never be returned
const SECRET_FIELD = /(apiKey|token|password|secret|privateKey)$/i;

/**
 * Parse a Flood JSON response removing its secrets
 * @param {string|null} text 
 */
function parseWithoutSecrets(text){
    return JSON.parse(
        text,
        // Booleans such as "hasWebsiteApiKey" are not secrets
        (key, value) => SECRET_FIELD.test(key) && typeof value !== 'boolean' ? undefined : value
    );
}

/**
 * Save history
 * @param {import('express').Request} request 
 * @param {import('express').Response} response 
 */
async function saveHistory(request, response){

    const receiptURL    = `https://api-stats.floodsoftware.cloud/api/1.0/ms/sales/find`;
    const documentsURL  = `https://api.floodsoftware.cloud/api/1.0/ms/documents/aggregate`;

    let connection = null;
    try{

        const schema = await schemas.syncSchema.safeParseAsync(request.body);
        if(schema.error){
            throw new Error(schema.error);
        }

        const days = helper.getDaysBetween(schema.data.fromPeriod, schema.data.toPeriod);

        response.sendStatus(200);

        // Get connection
        connection = await pool.getConnection();

        // Receipt..

        console.log("Starting with receipt..");

        for await (const day of days){

            console.log("Getting for day", day);

            const responseReceipt = 
                await fetch(
                    receiptURL,
                    {
                        method: "POST",
                        headers: {
                            'Content-Type': 'application/json',
                            'Authorization': `Bearer ${schema.data.jwt}`
                        },
                        body: JSON.stringify(
                            {
                                "query": {
                                    "query": {
                                        "receiptType": "receipt",
                                        "sType": false,
                                        "date": {
                                            "$gte": `${day}T00:00:00.000Z`,
                                            "$lte": `${day}T23:59:59.999Z`
                                        }
                                    },
                                    "options": {
                                        "sort": {
                                            "date": 1
                                        },
                                        "skip": 0,
                                        "limit": 10000000,
                                        "projection": {
                                            "insertDate": false,
                                            "updateDate": false
                                        }
                                    }
                                }
                            }
                        )
                    }
                );

            const json = await responseReceipt.json();
            if(json.error && json.error.code > 0){
                throw new Error("Error during sync of receipt");
            }

            for await (const item of json.data.data){
                await pool.query(
                    `INSERT INTO ${schema.data.idCorporate}_history (data, provider, period_date) VALUES (?, ?, ?)`,
                    [
                        JSON.stringify(item),
                        'flood',
                        day
                    ]
                );
            }

        }

        console.log("Starting with invoices...");

        for await (const day of days){

            console.log("Getting for day", day);

            const responseInvoices = 
                await fetch(
                    documentsURL,
                    {
                        method: "POST",
                        headers: {
                            'Content-Type': 'application/json',
                            'Authorization': `Bearer ${schema.data.jwt}`
                        },
                        body: JSON.stringify(
                            {
                                "query": {
                                    "pipeline": [
                                        {
                                            "$match": {
                                            "type": "invoice",
                                            "date": {
                                                "$gte": `${day}T00:00:00.000Z`,
                                                "$lte": `${day}T23:59:59.999Z`
                                            }
                                            }
                                        },
                                        {
                                            "$sort": {
                                                "date": 1
                                            }
                                        },
                                        {
                                            "$skip": 0
                                        },
                                        {
                                            "$limit": 10000000
                                        },
                                        {
                                            "$project": {
                                                "insertDate": 0,
                                                "updateDate": 0
                                            }
                                        }
                                    ]
                                }
                            }
                        )
                    }
                );

            const json = await responseInvoices.json();
            if(json.error && json.error.code > 0){
                throw new Error("Error during sync of receipt");
            }

            for await (const item of json.data.data){
                await pool.query(
                    `INSERT INTO ${schema.data.idCorporate}_history (data, provider, period_date) VALUES (?, ?, ?)`,
                    [
                        JSON.stringify(item),
                        'flood',
                        day
                    ]
                );
            }

        }

        console.log("Starting with credit notes...");

        for await (const day of days){

            console.log("Getting for day", day);

            const responseInvoices = 
                await fetch(
                    documentsURL,
                    {
                        method: "POST",
                        headers: {
                            'Content-Type': 'application/json',
                            'Authorization': `Bearer ${schema.data.jwt}`
                        },
                        body: JSON.stringify(
                            {
                                "query": {
                                    "pipeline": [
                                        {
                                            "$match": {
                                            "type": "credit-note",
                                            "date": {
                                                "$gte": `${day}T00:00:00.000Z`,
                                                "$lte": `${day}T23:59:59.999Z`
                                            }
                                            }
                                        },
                                        {
                                            "$sort": {
                                                "date": 1
                                            }
                                        },
                                        {
                                            "$skip": 0
                                        },
                                        {
                                            "$limit": 10000000
                                        },
                                        {
                                            "$project": {
                                                "insertDate": 0,
                                                "updateDate": 0
                                            }
                                        }
                                    ]
                                }
                            }
                        )
                    }
                );

            const json = await responseInvoices.json();
            if(json.error && json.error.code > 0){
                throw new Error("Error during sync of credit note");
            }

            for await (const item of json.data.data){
                await pool.query(
                    `INSERT INTO ${schema.data.idCorporate}_history (data, provider, period_date) VALUES (?, ?, ?)`,
                    [
                        JSON.stringify(item),
                        'flood',
                        day
                    ]
                );
            }

        }

    }catch(e){
        console.error("Error during sync");
    }finally{
        if(connection){
            await connection.release();
        }
    }

}

/**
 * Get group, companies and stores of a Flood group
 * @param {import('express').Request} request 
 * @param {import('express').Response} response 
 */
async function getGroup(request, response){

    const schema = await schemas.getGroupSchema.safeParseAsync(request.query);
    if(!schema.success){
        response.status(400).json({ error: "Invalid parameters", details: schema.error.issues });
        return;
    }

    try{

        const [row] = await pool.query(
            `SELECT id_group, \`group\`, companies, stores
             FROM groups_flood_data
             WHERE id_group = ?
             ORDER BY id DESC
             LIMIT 1`,
            [schema.data.idGroup]
        );

        if(!row){
            response.status(404).json({ error: "Group not found" });
            return;
        }

        // The columns hold the raw Flood responses: only their content is returned
        response.json(
            {
                idGroup   : row.id_group,
                group     : parseWithoutSecrets(row.group)?.data ?? null,
                companies : parseWithoutSecrets(row.companies)?.data?.data ?? [],
                stores    : parseWithoutSecrets(row.stores)?.data?.data ?? []
            }
        );

    }catch(e){
        console.error("Error reading group", e);
        response.status(500).json({ error: "Error reading group" });
    }

}

module.exports = { saveHistory, getGroup };