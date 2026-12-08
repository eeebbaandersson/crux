const { Pool } = require('pg');

// createPool maintains a pool of active connections shared across requests
// instead of opening and closing a new connection for every query.
const pool = new Pool({
    host: process.env.DB_HOST,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    port: process.env.DB_PORT,
    max: 10,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 2000,
});

// pg's pool.query() returns a Promise automatically
module.exports = pool;