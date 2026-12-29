const db = require('./db');

// Safe to run every time the server starts: it only adds what is missing
// and never changes or deletes existing rows.
module.exports = () => db.none(`
    CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        username VARCHAR(50) UNIQUE NOT NULL,
        password VARCHAR(255) NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS messages (
        id SERIAL PRIMARY KEY,
        user_id INTEGER REFERENCES users(id),
        text TEXT NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );

    -- client_id is made by the browser. If the same message is sent twice
    -- because of a bad connection, the unique index keeps only one.
    ALTER TABLE messages ADD COLUMN IF NOT EXISTS client_id UUID;
    CREATE UNIQUE INDEX IF NOT EXISTS messages_client_idx ON messages (user_id, client_id);

    CREATE TABLE IF NOT EXISTS private_messages (
        id SERIAL PRIMARY KEY,
        sender_id INTEGER NOT NULL REFERENCES users(id),
        receiver_id INTEGER NOT NULL REFERENCES users(id),
        text TEXT NOT NULL,
        client_id UUID NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        delivered_at TIMESTAMPTZ,
        read_at TIMESTAMPTZ,
        UNIQUE (sender_id, client_id)
    );
    CREATE INDEX IF NOT EXISTS private_messages_sender_idx ON private_messages (sender_id, receiver_id, id);
    CREATE INDEX IF NOT EXISTS private_messages_receiver_idx ON private_messages (receiver_id, sender_id, id);
`);
