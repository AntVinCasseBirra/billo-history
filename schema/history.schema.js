const z = require('zod').z;

const getHistorySchema = 
    z.object(
        {
            // Used in the table name, so only safe characters are allowed
            idCorporate : z.string().regex(/^[A-Za-z0-9_]+$/),
            fromPeriod  : z.iso.date(),
            toPeriod    : z.iso.date(),
            cursor      : z.coerce.number().int().min(0).default(0)
        }
    ).refine(
        (data) => data.fromPeriod <= data.toPeriod,
        {
            message : "fromPeriod must not be after toPeriod",
            path    : ["fromPeriod"]
        }
    );

const hasHistorySchema = 
    z.object(
        {
            idGroup : z.coerce.number().int().positive()
        }
    );

module.exports = {getHistorySchema, hasHistorySchema};
