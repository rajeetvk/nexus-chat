require('dotenv').config();
const db = require('./config/db'); // Load and test the database connection
const createTables = require('./config/schema');
const express = require("express");
const app = express();
const http = require('http');
const path = require('path');
const server = http.createServer(app);
const { Server } = require("socket.io");
const jwt = require('jsonwebtoken');

if (!process.env.JWT_SECRET) {
    console.error('JWT_SECRET is missing. Add it to your environment variables.');
    process.exit(1);
}

const io = new Server(server);

const onlineUsers = new Map();

const MAX_LENGTH = 2000;   // characters in one message
const MAX_MESSAGES = 10;   // messages per user...
const MESSAGE_WINDOW = 10 * 1000; // ...in 10 seconds
const messageCounts = new Map();

// Returns the reason a message is refused, or null when it is fine
function checkMessage(userId, text) {
    if (typeof text !== 'string' || !text.trim()) return 'Message is empty.';
    if (text.length > MAX_LENGTH) return `Message is too long. The limit is ${MAX_LENGTH} characters.`;

    const count = messageCounts.get(userId) || 0;
    if (count >= MAX_MESSAGES) return 'You are sending messages too fast. Please wait a few seconds.';
    if (count === 0) setTimeout(() => messageCounts.delete(userId), MESSAGE_WINDOW);
    messageCounts.set(userId, count + 1);
    return null;
}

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

io.use((socket, next) => {
    const token = socket.handshake.auth.token;
    jwt.verify(token, process.env.JWT_SECRET, (err, decodedUser) => {
        if (err) {
            return next(new Error("Authentication Error."))
        }
        socket.user = decodedUser;
        next();

    })
})
io.on('connection', (socket) => {
    console.log('A user connected:', socket.user.username);
    onlineUsers.set(socket.user.username, socket.id);
    io.emit('online users', Array.from(onlineUsers.keys()));

    // Close the connection when the token expires
    const expiryTimer = setTimeout(() => socket.disconnect(true), socket.user.exp * 1000 - Date.now());

    // Take the newest 50 messages, then put them back in reading order
    db.any(`SELECT username, text FROM (
                SELECT messages.id, users.username, messages.text
                FROM messages JOIN users ON messages.user_id = users.id
                ORDER BY messages.id DESC LIMIT 50
            ) AS latest ORDER BY id ASC`)
        .then(history => {
            socket.emit('chat history', history);
        })
        .catch(error => {
            console.error('Error loading chat history:', error);
        });

    socket.on('chat message', async (msg) => {
        const problem = checkMessage(socket.user.id, msg);
        if (problem) return socket.emit('chat error', problem);

        try {
            await db.none('INSERT INTO messages (user_id,text) VALUES ($1,$2)', [socket.user.id, msg]);

            io.emit('chat message', { username: socket.user.username, text: msg });

        }
        catch (error) {
            console.error('Error saving message:', error);
        }
    });
    socket.on('private message', (data) => {
        const { targetUsername, text } = data || {};
        if (typeof targetUsername !== 'string') return;

        const problem = checkMessage(socket.user.id, text);
        if (problem) return socket.emit('chat error', problem);

        const targetSocketId = onlineUsers.get(targetUsername);

        if (targetSocketId) {
            io.to(targetSocketId).emit('private message', { username: socket.user.username, text: text });
            socket.emit('private message', { username: socket.user.username, text: text });
        }
    });

    socket.on('typing', () => {
    socket.broadcast.emit('user typing', socket.user.username);
});

socket.on('stop typing', () => {
    socket.broadcast.emit('user stopped typing', socket.user.username);
});

socket.on('disconnect', () => {
    clearTimeout(expiryTimer);
    console.log('User disconnected:', socket.user.username);

    onlineUsers.delete(socket.user.username);
    io.emit('online users', Array.from(onlineUsers.keys()));
});
});



const PORT = process.env.PORT || 9000;

// Make sure all tables exist before accepting users
createTables()
    .then(() => server.listen(PORT, () => console.log(`server is running on port ${PORT}`)))
    .catch((error) => {
        console.error('Could not prepare the database:', error);
        process.exit(1);
    });
