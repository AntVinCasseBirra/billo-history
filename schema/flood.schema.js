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

module.exports = {syncSchema};
