const db = require('../config/db');
const { checkMessage } = require('./limits');

const COLUMNS = `m.id, u.username AS "from", m.text, m.client_id AS "clientId", m.created_at::timestamptz AS "createdAt"`;

// The newest 50 messages, oldest first
async function sendHistory(socket) {
    const rows = await db.any(`SELECT ${COLUMNS} FROM messages m JOIN users u ON u.id = m.user_id
                               ORDER BY m.id DESC LIMIT 50`);
    socket.emit('chat history', rows.reverse());
}

function globalChat(io, socket, handle) {
    const { id: userId } = socket.user;

    handle('chat message', async ({ text, clientId }) => {
        const problem = checkMessage(userId, text, clientId);
        if (problem) return { error: problem };

        const isNew = await db.oneOrNone(`INSERT INTO messages (user_id, text, client_id) VALUES ($1, $2, $3)
                                          ON CONFLICT (user_id, client_id) DO NOTHING RETURNING id`, [userId, text, clientId]);
        const message = await db.one(`SELECT ${COLUMNS} FROM messages m JOIN users u ON u.id = m.user_id
                                      WHERE m.user_id = $1 AND m.client_id = $2`, [userId, clientId]);

        // A repeat of a message we already saved is confirmed, but not shown again
        if (isNew) io.emit('chat message', message);
        return { message };
    });
}

module.exports = { globalChat, sendHistory };
