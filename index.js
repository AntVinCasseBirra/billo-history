require('dotenv').config();

const express = require('express');
const flood   = require('./apis/flood');
const history = require('./apis/history');
const proxy   = require('./proxy');
const app     = express();

app.use(express.json());

// Proxy
app.use(proxy);

// Flood
app.post("/api/v1/flood/saveHistory", flood.saveHistory);
app.get("/api/v1/flood/getGroup", flood.getGroup);

// History
app.get("/api/v1/hasHistory", history.hasHistory);
app.get("/api/v1/getHistory", history.getHistory);

app.listen(process.env.PORT, () => {
    console.log("Listening on port", process.env.PORT);
})