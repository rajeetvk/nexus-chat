const token = sessionStorage.getItem('chat_token');
const me = sessionStorage.getItem('chat_username');

const chatList = document.getElementById('chat-list');
const chatTitle = document.getElementById('chat-title');
const connectionBar = document.getElementById('connection');
const messagesBox = document.getElementById('messages');
const typingIndicator = document.getElementById('typing-indicator');
const form = document.getElementById('form');
const input = document.getElementById('input');

const socket = io({ auth: { token } });

// ---------- State ----------

const GLOBAL = null;     // the key of the global chat. Private chats use the other person's username
const MAX_KEPT = 200;    // messages kept on screen for one chat
const chats = new Map(); // key -> chat
let activeKey = GLOBAL;
let onlineUsers = [];
const unsent = [];       // my messages that the server has not confirmed yet

function getChat(key) {
    if (!chats.has(key)) {
        chats.set(key, { messages: new Map(), unread: 0, lastId: 0, seenUpTo: 0, loaded: key === GLOBAL, typing: new Set() });
    }
    return chats.get(key);
}
getChat(GLOBAL);

const inOrder = (chat) => Array.from(chat.messages.values()).sort((a, b) => a.id - b.id);

// Ticks only move forward: sent -> delivered -> seen
const RANK = { sent: 0, delivered: 1, seen: 2 };
function raiseStatus(message, status) {
    if (RANK[status] > RANK[message.status]) message.status = status;
}

// Add or update one message. The database id decides the order for everyone.
function store(chat, message) {
    const known = chat.messages.get(message.id);
    if (known) {
        raiseStatus(known, message.status);
    } else {
        chat.messages.set(message.id, message);
        if (chat.messages.size > MAX_KEPT) chat.messages.delete(inOrder(chat)[0].id);
    }
    chat.lastId = Math.max(chat.lastId, message.id);

    // It is saved now, so it is no longer waiting
    const waiting = unsent.findIndex((item) => item.clientId === message.clientId && message.from === me);
    if (waiting !== -1) unsent.splice(waiting, 1);
}

// `history` is the newest part of a chat. Drop anything older, so there is never a hole in the middle.
function storeHistory(chat, history) {
    history.forEach((message) => store(chat, message));
    if (history.length === 50) {
        for (const id of chat.messages.keys()) if (id < history[0].id) chat.messages.delete(id);
    }
}

// ---------- Drawing ----------

// textContent shows user input as plain text, so it can never run as HTML
function element(tag, className, text = '') {
    const node = document.createElement(tag);
    node.className = className;
    node.textContent = text;
    return node;
}

function drawChatList() {
    const people = new Set([...chats.keys(), ...onlineUsers]);
    people.delete(GLOBAL);
    people.delete(me);
    const recent = (name) => chats.get(name)?.lastId || 0;
    const names = Array.from(people).sort((a, b) => recent(b) - recent(a) || a.localeCompare(b));

    chatList.replaceChildren(...[GLOBAL, ...names].map((key) => {
        const button = element('button', 'chat-item');
        button.type = 'button';
        if (key === activeKey) {
            button.classList.add('active');
            button.setAttribute('aria-current', 'true');
        }
        if (key !== GLOBAL) {
            const isOnline = onlineUsers.includes(key);
            const dot = element('span', isOnline ? 'dot online' : 'dot');
            dot.title = isOnline ? 'Online' : 'Offline';
            button.append(dot);
        }
        button.append(element('span', 'chat-name', key === GLOBAL ? 'Global Chat' : key));
        const unread = chats.get(key)?.unread || 0;
        if (unread) {
            const badge = element('span', 'badge', unread > 99 ? '99+' : unread);
            badge.title = `${unread} unread`;
            button.append(badge);
        }
        button.addEventListener('click', () => openChat(key));
        const row = element('li', '');
        row.append(button);
        return row;
    }));

    chatTitle.textContent = activeKey === GLOBAL ? 'Global Chat'
        : `Private chat with ${activeKey} (${onlineUsers.includes(activeKey) ? 'online' : 'offline'})`;
}

function drawMessage(from, text, info) {
    const row = element('div', from === me ? 'message self' : 'message');
    const infoLine = element('div', 'message-info');
    infoLine.append(...info);
    row.append(element('div', 'message-username', from), element('div', 'message-bubble', text), infoLine);
    return row;
}

const TICKS = { sent: ['✓', 'Sent'], delivered: ['✓✓', 'Delivered'], seen: ['✓✓', 'Seen'] };

function drawSaved(message) {
    const time = new Date(message.createdAt);
    const info = [element('span', '', time.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))];
    info[0].title = time.toLocaleString();
    if (message.from === me && message.status) {
        const [ticks, label] = TICKS[message.status];
        info.push(element('span', message.status, ` ${ticks} ${label}`));
    }
    return drawMessage(message.from, message.text, info);
}

function drawUnsent(item) {
    if (!item.error) return drawMessage(me, item.text, ['Sending...']);
    const retry = element('button', 'retry', 'Try again');
    retry.type = 'button';
    retry.addEventListener('click', () => {
        item.error = null;
        drawMessages();
        sendWaiting();
    });
    return drawMessage(me, item.text, [`Not sent. ${item.error} `, retry]);
}

function drawMessages(scrollDown = false) {
    const nearBottom = messagesBox.scrollHeight - messagesBox.scrollTop - messagesBox.clientHeight < 80;
    const chat = getChat(activeKey);
    const rows = [
        ...inOrder(chat).map(drawSaved),
        ...unsent.filter((item) => item.key === activeKey).map(drawUnsent)
    ];
    if (rows.length === 0) rows.push(element('div', 'empty', chat.loaded ? 'No messages yet. Say hello!' : 'Loading...'));
    messagesBox.replaceChildren(...rows);
    if (nearBottom || scrollDown) messagesBox.scrollTop = messagesBox.scrollHeight;
}

function drawTyping() {
    const names = Array.from(getChat(activeKey).typing);
    typingIndicator.textContent = names.length === 0 ? ''
        : names.length > 2 ? 'Several people are typing...'
        : `${names.join(' and ')} ${names.length === 1 ? 'is' : 'are'} typing...`;
}

// ---------- Opening and reading chats ----------

const isWatching = (key) => key === activeKey && document.visibilityState === 'visible';

async function loadChat(key) {
    try {
        const answer = await socket.timeout(10000).emitWithAck('open conversation', { username: key });
        if (!answer.messages) return;
        const chat = getChat(key);
        storeHistory(chat, answer.messages);
        chat.loaded = true;
        if (key === activeKey) drawMessages(true);
        markSeen();
    } catch {
        // The connection dropped. This runs again after reconnecting.
    }
}

function openChat(key) {
    if (key !== activeKey) stopTyping();
    activeKey = key;
    const chat = getChat(key);
    if (key === GLOBAL) chat.unread = 0;
    if (!chat.loaded && socket.connected) loadChat(key);
    drawChatList();
    drawMessages(true);
    drawTyping();
    markSeen();
    input.focus();
}

// "Seen" means this chat is open and the browser tab is visible
function markSeen() {
    if (!isWatching(activeKey)) return;
    const chat = getChat(activeKey);
    if (activeKey !== GLOBAL) {
        const received = inOrder(chat).filter((message) => message.from !== me);
        const newest = received.length ? received[received.length - 1].id : 0;
        if (!chat.loaded || newest <= chat.seenUpTo || !socket.connected) return;
        socket.emit('seen', { username: activeKey, upToId: newest });
        chat.seenUpTo = newest;
    }
    chat.unread = 0;
    drawChatList();
}
document.addEventListener('visibilitychange', markSeen);

// ---------- Connection ----------

socket.on('connect', () => {
    connectionBar.hidden = true;
    // Messages may have arrived while we were away, so load private chats again
    for (const [key, chat] of chats) {
        chat.typing.clear();
        chat.seenUpTo = 0;
        if (key !== GLOBAL) chat.loaded = false;
    }
    if (activeKey !== GLOBAL) loadChat(activeKey);
    drawTyping();
    sendWaiting();
});

socket.on('connect_error', (error) => {
    // Only a refused token means "log in again". Network problems are retried automatically.
    if (error.message === 'Authentication Error.') logout();
    else connectionBar.hidden = false;
});

socket.on('disconnect', (reason) => {
    connectionBar.hidden = false;
    // The server closed us because the token expired. Connecting again is refused, which opens the login page.
    if (reason === 'io server disconnect') socket.connect();
});

// ---------- Incoming events ----------

socket.on('online users', (usernames) => {
    onlineUsers = usernames;
    drawChatList();
});

socket.on('chat history', (history) => {
    storeHistory(getChat(GLOBAL), history);
    if (activeKey === GLOBAL) drawMessages(true);
});

socket.on('conversations', (list) => {
    for (const { username, lastId, unread } of list) {
        const chat = getChat(username);
        chat.lastId = Math.max(chat.lastId, lastId);
        chat.unread = unread;
    }
    if (list.length) socket.emit('delivered', { upToId: Math.max(...list.map((item) => item.lastId)) });
    drawChatList();
    markSeen();
});

socket.on('chat message', (message) => receive(GLOBAL, message));

socket.on('private message', (message) => {
    const key = message.from === me ? message.to : message.from;
    receive(key, message);
    if (message.from !== me && !isWatching(key)) socket.emit('delivered', { upToId: message.id });
});

function receive(key, message) {
    const chat = getChat(key);
    store(chat, message);
    chat.typing.delete(message.from);
    if (message.from !== me && !isWatching(key)) chat.unread++;
    if (key === activeKey) {
        drawMessages(message.from === me);
        drawTyping();
    }
    drawChatList();
    markSeen();
}

socket.on('message status', ({ username, status, upToId }) => {
    for (const message of getChat(username).messages.values()) {
        if (message.from === me && message.id <= upToId) raiseStatus(message, status);
    }
    if (username === activeKey) drawMessages();
});

// I read this chat in another tab
socket.on('conversation seen', ({ username }) => {
    getChat(username).unread = 0;
    drawChatList();
});

// ---------- Typing ----------

let typingTimer = null;

function stopTyping() {
    if (!typingTimer) return;
    clearTimeout(typingTimer);
    typingTimer = null;
    socket.volatile.emit('stop typing', activeKey);
}

input.addEventListener('input', () => {
    if (!typingTimer) socket.volatile.emit('typing', activeKey);
    clearTimeout(typingTimer);
    typingTimer = setTimeout(stopTyping, 2000);
});

function setTyping({ from, isPrivate }, isTyping) {
    if (from === me) return;
    const names = getChat(isPrivate ? from : GLOBAL).typing;
    if (isTyping) names.add(from);
    else names.delete(from);
    drawTyping();
}
socket.on('user typing', (data) => setTyping(data, true));
socket.on('user stopped typing', (data) => setTyping(data, false));

// ---------- Sending ----------

// A random id made here lets the server notice a message that is sent twice
function newId() {
    if (crypto.randomUUID) return crypto.randomUUID();
    const hex = Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('');
    return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
}

// Send waiting messages one by one, so they keep their order.
// Without an answer they stay in the list and are sent again.
let isSending = false;
async function sendWaiting() {
    if (isSending) return;
    isSending = true;
    let item;
    while (socket.connected && (item = unsent.find((entry) => !entry.error))) {
        const { key, text, clientId } = item;
        try {
            const answer = key === GLOBAL
                ? await socket.timeout(5000).emitWithAck('chat message', { text, clientId })
                : await socket.timeout(5000).emitWithAck('private message', { to: key, text, clientId });
            if (answer.error) item.error = answer.error;
            else store(getChat(key), answer.message);
        } catch {
            continue; // no answer in time: try the same message again
        }
        if (key === activeKey) drawMessages();
    }
    isSending = false;
}

form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!input.value.trim()) return;
    unsent.push({ key: activeKey, text: input.value, clientId: newId(), error: null });
    input.value = '';
    stopTyping();
    drawMessages(true);
    sendWaiting();
});

// ---------- Start ----------

function logout() {
    sessionStorage.removeItem('chat_token');
    sessionStorage.removeItem('chat_username');
    window.location.href = '/login.html';
}
document.getElementById('logout').addEventListener('click', logout);
document.getElementById('current-username').textContent = me;
drawChatList();
drawMessages();
