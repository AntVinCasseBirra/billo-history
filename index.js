require('dotenv').config();

const express = require('express');
const flood   = require('./apis/flood');
const proxy   = require('./proxy');
const app     = express();

app.use(express.json());

// Proxy
app.use(proxy);

// Flood
app.post("/api/v1/flood/saveHistory", flood.saveHistory);

app.listen(process.env.PORT, () => {
    console.log("Listening on port", process.env.PORT);
})