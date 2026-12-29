require('dotenv').config();
const db = require('./config/db'); // Load and test the database connection
const createTables = require('./config/schema');
const express = require("express");
const app = express();
const http = require('http');
const path = require('path');
const server = http.createServer(app);
const { Server } = require("socket.io");
const startSockets = require('./sockets');

if (!process.env.JWT_SECRET) {
    console.error('JWT_SECRET is missing. Add it to your environment variables.');
    process.exit(1);
}

const io = new Server(server);

// Behind a proxy, read the visitor's real IP address (used by the rate limits).
// 3 is what Render users report. Set TRUST_PROXY if your host uses another number.
app.set('trust proxy', Number(process.env.TRUST_PROXY || (process.env.RENDER ? 3 : 0)));

// Middleware to parse incoming JSON data from forms
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Serve static files from the 'public' folder
app.use(express.static(path.join(__dirname, 'public')));

// Import and mount our new Authentication Routes
const authRoutes = require('./routes/auth');
app.use('/auth', authRoutes);

// Live chat: see the sockets folder
startSockets(io);

const PORT = process.env.PORT || 9000;

// Make sure all tables exist before accepting users
createTables()
    .then(() => server.listen(PORT, () => console.log(`server is running on port ${PORT}`)))
    .catch((error) => {
        console.error('Could not prepare the database:', error);
        process.exit(1);
    });
