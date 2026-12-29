const z = require('zod').z;

const syncSchema = 
    z.object(
        {
            idCorporate : z.string(),
            jwt         : z.string(),
            fromPeriod  : z.string(),
            toPeriod    : z.string()
        }
    );

const getGroupSchema = 
    z.object(
        {
            idGroup : z.coerce.number().int().positive()
        }
    );

module.exports = {syncSchema, getGroupSchema};
