// username -> { id, sockets }. One user can have many tabs, so keep every socket id.
const online = new Map();

// All tabs of one user join the same room
const roomOf = (userId) => `user:${userId}`;

function trackPresence(io, socket) {
    const { id, username } = socket.user;
    const sendList = (target) => target.emit('online users', Array.from(online.keys()));

    socket.join(roomOf(id));
    if (online.has(username)) {
        online.get(username).sockets.add(socket.id);
        sendList(socket);
    } else {
        online.set(username, { id, sockets: new Set([socket.id]) });
        sendList(io);
    }

    // The user is offline only when the last tab is closed
    socket.on('disconnect', () => {
        const user = online.get(username);
        user.sockets.delete(socket.id);
        if (user.sockets.size === 0) {
            online.delete(username);
            sendList(io);
        }
    });
}

// `to` is a username in a private chat, and null in the global chat
function trackTyping(socket) {
    const forward = (event) => (to) => {
        const from = socket.user.username;
        if (typeof to === 'string') {
            const target = online.get(to);
            if (target) socket.to(roomOf(target.id)).emit(event, { from, isPrivate: true });
        } else {
            socket.broadcast.emit(event, { from, isPrivate: false });
        }
    };
    socket.on('typing', forward('user typing'));
    socket.on('stop typing', forward('user stopped typing'));
}

module.exports = { roomOf, trackPresence, trackTyping };
