const db = require('../config/db');
const { checkMessage } = require('./limits');
const { roomOf } = require('./presence');

const SELECT = `SELECT m.id, s.username AS "from", r.username AS "to", m.text,
                       m.client_id AS "clientId", m.created_at AS "createdAt",
                       CASE WHEN m.read_at IS NOT NULL THEN 'seen'
                            WHEN m.delivered_at IS NOT NULL THEN 'delivered'
                            ELSE 'sent' END AS status
                FROM private_messages m
                JOIN users s ON s.id = m.sender_id
                JOIN users r ON r.id = m.receiver_id`;

const findUser = (username) => typeof username === 'string'
    ? db.oneOrNone('SELECT id, username FROM users WHERE username = $1', [username])
    : null;

// Everyone this user has talked to, with the number of unread messages
async function sendConversations(socket) {
    const rows = await db.any(`
        SELECT u.username, c.last_id AS "lastId", c.unread
        FROM (SELECT CASE WHEN sender_id = $1 THEN receiver_id ELSE sender_id END AS other_id,
                     MAX(id) AS last_id,
                     (COUNT(*) FILTER (WHERE receiver_id = $1 AND read_at IS NULL))::int AS unread
              FROM private_messages
              WHERE sender_id = $1 OR receiver_id = $1
              GROUP BY other_id) c
        JOIN users u ON u.id = c.other_id
        ORDER BY c.last_id DESC`, [socket.user.id]);
    socket.emit('conversations', rows);
}

function privateChat(io, socket, handle) {
    const { id: userId, username } = socket.user;

    handle('open conversation', async ({ username: other }) => {
        const user = await findUser(other);
        if (!user) return { error: 'User not found.' };
        const rows = await db.any(`${SELECT}
            WHERE (m.sender_id = $1 AND m.receiver_id = $2) OR (m.sender_id = $2 AND m.receiver_id = $1)
            ORDER BY m.id DESC LIMIT 50`, [userId, user.id]);
        return { messages: rows.reverse() };
    });

    // Save first, then send to every tab of both people. If the other person
    // is offline, the message waits in the database until they connect.
    handle('private message', async ({ to, text, clientId }) => {
        const problem = checkMessage(userId, text, clientId);
        if (problem) return { error: problem };
        const receiver = await findUser(to);
        if (!receiver || receiver.id === userId) return { error: 'You cannot send a message to this user.' };

        const isNew = await db.oneOrNone(`INSERT INTO private_messages (sender_id, receiver_id, text, client_id)
                                          VALUES ($1, $2, $3, $4)
                                          ON CONFLICT (sender_id, client_id) DO NOTHING RETURNING id`,
                                          [userId, receiver.id, text, clientId]);
        const message = await db.one(`${SELECT} WHERE m.sender_id = $1 AND m.client_id = $2`, [userId, clientId]);
        if (isNew) io.to(roomOf(userId)).to(roomOf(receiver.id)).emit('private message', message);
        return { message };
    });

    // The browser received every private message up to this id
    handle('delivered', async ({ upToId }) => {
        if (!Number.isSafeInteger(upToId)) return;
        const senders = await db.any(`
            WITH changed AS (UPDATE private_messages SET delivered_at = now()
                             WHERE receiver_id = $1 AND id <= $2 AND delivered_at IS NULL
                             RETURNING id, sender_id)
            SELECT sender_id, MAX(id) AS up_to FROM changed GROUP BY sender_id`, [userId, upToId]);
        for (const { sender_id, up_to } of senders) {
            io.to(roomOf(sender_id)).emit('message status', { username, status: 'delivered', upToId: up_to });
        }
    });

    // The user has this chat open and has seen every message up to this id
    handle('seen', async ({ username: other, upToId }) => {
        const sender = await findUser(other);
        if (!sender || !Number.isSafeInteger(upToId)) return;
        const { up_to } = await db.one(`
            WITH changed AS (UPDATE private_messages
                             SET read_at = now(), delivered_at = COALESCE(delivered_at, now())
                             WHERE receiver_id = $1 AND sender_id = $2 AND id <= $3 AND read_at IS NULL
                             RETURNING id)
            SELECT MAX(id) AS up_to FROM changed`, [userId, sender.id, upToId]);
        if (!up_to) return;
        io.to(roomOf(sender.id)).emit('message status', { username, status: 'seen', upToId: up_to });
        socket.to(roomOf(userId)).emit('conversation seen', { username: other }); // my other tabs
    });
}

module.exports = { privateChat, sendConversations };
