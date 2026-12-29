const schemas = require('../schema/flood.schema');
const helper  = require('../helper');
const pool    = require('../pool');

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

module.exports = { saveHistory };