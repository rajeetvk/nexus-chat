require('dotenv').config();
const createTables = require('../config/schema');

// The server also does this on every start. This script is for running it by hand.
createTables()
  .then(() => {
    console.log('Tables are ready!');
    process.exit(0);
  })
  .catch((error) => {
    console.error('Error creating tables:', error);
    process.exit(1);
  });
