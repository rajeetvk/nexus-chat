const MAX_LENGTH = 2000;          // characters in one message
const MAX_MESSAGES = 10;          // messages per user...
const MESSAGE_WINDOW = 10 * 1000; // ...in 10 seconds
const MAX_EVENTS = 200;           // events of any kind per connection in the same time

const UUID_RULE = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const messageCounts = new Map();

// Returns the reason a message is refused, or null when it is fine
function checkMessage(userId, text, clientId) {
    if (typeof text !== 'string' || !text.trim()) return 'Message is empty.';
    if (text.length > MAX_LENGTH) return `Message is too long. The limit is ${MAX_LENGTH} characters.`;
    if (typeof clientId !== 'string' || !UUID_RULE.test(clientId)) return 'Message has no valid id.';

    const count = messageCounts.get(userId) || 0;
    if (count >= MAX_MESSAGES) return 'You are sending messages too fast. Please wait a few seconds.';
    if (count === 0) setTimeout(() => messageCounts.delete(userId), MESSAGE_WINDOW);
    messageCounts.set(userId, count + 1);
    return null;
}

// Ignore a connection that sends far more events than the chat page ever does
function limitEvents(socket) {
    let count = 0;
    const timer = setInterval(() => { count = 0; }, MESSAGE_WINDOW);
    socket.on('disconnect', () => clearInterval(timer));
    socket.use((event, next) => { if (++count <= MAX_EVENTS) next(); });
}

module.exports = { checkMessage, limitEvents };
