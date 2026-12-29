const schemas = require('../schema/history.schema');
const pool    = require('../pool');

const HISTORY_BATCH_SIZE = 2000;

/**
 * Get history by period, in batches of HISTORY_BATCH_SIZE records.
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

    try{

        // One extra record tells whether there is another batch
        const rows = await pool.query(
            `SELECT id, provider, data, DATE_FORMAT(period_date, '%Y-%m-%d') AS period_date
             FROM \`${idCorporate}_history\`
             WHERE period_date BETWEEN ? AND ? AND id > ?
             ORDER BY id
             LIMIT ?`,
            [fromPeriod, toPeriod, cursor, HISTORY_BATCH_SIZE + 1]
        );

        const hasMore = rows.length > HISTORY_BATCH_SIZE;
        const batch   = rows.slice(0, HISTORY_BATCH_SIZE);

        response.json(
            {
                data: batch.map(
                    (row) => ({
                        id          : row.id,
                        provider    : row.provider,
                        period_date : row.period_date,
                        // Depending on the server version the driver may return JSON as a string
                        data        : typeof row.data === 'string' ? JSON.parse(row.data) : row.data
                    })
                ),
                count      : batch.length,
                nextCursor : hasMore ? batch[batch.length - 1].id : null
            }
        );

    }catch(e){
        if(e.code === 'ER_NO_SUCH_TABLE'){
            response.status(404).json({ error: "History not found for this corporate" });
            return;
        }
        console.error("Error reading history", e);
        response.status(500).json({ error: "Error reading history" });
    }

}

module.exports = { getHistory };
