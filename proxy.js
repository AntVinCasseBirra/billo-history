/**
 * Proxy
 * @param {import('express').Request} request 
 * @param {import('express').Response} response 
 * @param {import('express').NextFunction} next 
 */
async function proxy(request, response, next){
    if(request.headers['x-api-key'] == process.env.API_KEY){
        next();
        return;
    }
    response.sendStatus(401);
}

module.exports = proxy;