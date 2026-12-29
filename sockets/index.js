const jwt = require('jsonwebtoken');
const { limitEvents } = require('./limits');
const { trackPresence, trackTyping } = require('./presence');
const { globalChat, sendHistory } = require('./globalChat');
const { privateChat, sendConversations } = require('./privateChat');

module.exports = (io) => {
    // Check the token before the connection is accepted
    io.use((socket, next) => {
        jwt.verify(socket.handshake.auth.token, process.env.JWT_SECRET, (err, user) => {
            if (err) return next(new Error('Authentication Error.'));
            socket.user = user;
            next();
        });
    });

    io.on('connection', (socket) => {
        // Close the connection when the token expires
        const expiryTimer = setTimeout(() => socket.disconnect(true), socket.user.exp * 1000 - Date.now());
        socket.on('disconnect', () => clearTimeout(expiryTimer));

        // Run an event safely. Whatever `action` returns is the answer to the
        // browser, and an error can never stop the server.
        const handle = (event, action) => socket.on(event, async (data, reply) => {
            const answer = typeof reply === 'function' ? reply : () => {};
            try {
                answer(await action(data || {}) || {});
            } catch (error) {
                console.error(`Error in "${event}":`, error);
                answer({ error: 'Something went wrong. Please try again.' });
            }
        });

        limitEvents(socket);
        trackPresence(io, socket);
        trackTyping(socket);
        globalChat(io, socket, handle);
        privateChat(io, socket, handle);

        Promise.all([sendHistory(socket), sendConversations(socket)])
            .catch((error) => console.error('Error loading chats:', error));
    });
};
