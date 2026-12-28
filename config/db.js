// Import pg-promise and initialize it
const pgp = require('pg-promise')();

// Use SSL (required for Neon) and check that the server certificate is genuine
pgp.pg.defaults.ssl = { rejectUnauthorized: true };

// Connect to the database using your connection string
const db = pgp(process.env.DATABASE_URL);

// Test the connection
db.one('SELECT $1 AS value', 123)
  .then((data) => {
    console.log('Successfully connected to Postgres! Test Data:', data.value);
  })
  .catch((error) => {
    console.error('Failed to connect to Postgres:', error);
  });

// Export it so index.js can use it!
module.exports = db;