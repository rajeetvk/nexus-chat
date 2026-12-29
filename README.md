# Nexus Real-Time Chat

**Live Demo:** [https://realtime-chat-c270.onrender.com](https://realtime-chat-c270.onrender.com)

> Hosted on Render's free tier, so the first load can take 30 to 60 seconds while the server wakes up.

A real-time chat application built with Node.js, Express, Socket.IO and PostgreSQL. Users register, log in, and chat in one global room or privately with one person.

*(Note: The backend infrastructure, database logic, and WebSocket networking were engineered by Arjeet. The frontend UI and CSS were made with AI tools).*

## Features
* **Global chat:** Each message is saved in PostgreSQL, then sent to every connected user.
* **Chat history:** The newest 50 global messages load when you connect.
* **Private chats:** Each person has their own chat screen with an unread count. Messages are saved, so they survive a refresh and reach people who were offline.
* **Sent, delivered and seen:** Ticks show whether a private message was saved, reached the other browser, or was seen.
* **Same order for everyone:** Messages are sorted by database id, even when two people send at the same moment.
* **Safe resending:** Messages written during a connection problem are sent after reconnecting, and never saved twice.
* **Authentication:** Passwords are hashed with `bcrypt`. Login returns a JWT that is valid for 1 hour.
* **Protected sockets:** The JWT is verified during the Socket.IO handshake, and the connection is closed when the token expires.
* **Rate limits:** Limits on login attempts, sign-ups and messages (see [Security](#security)).
* **Online users:** A live list, kept in server memory. One account can be open in many tabs.
* **Message times:** Every message shows its time in the reader's own time zone, with a heading for each day.
* **Works on phones:** The chat list and the chat become two separate screens.
* **Typing indicator:** In a private chat, only the other person sees it.

## Tech Stack
* **Backend:** Node.js, Express 5
* **Real-time:** Socket.IO
* **Database:** PostgreSQL (hosted on Neon), accessed with `pg-promise`
* **Security:** `bcrypt`, `jsonwebtoken`, `express-rate-limit`
* **Frontend:** Plain HTML, CSS and JavaScript
* **Deployment:** Docker, Render

## Project Structure
```text
index.js                 Starts the web server
sockets/index.js         Socket authentication and setup
sockets/globalChat.js    Global messages and history
sockets/privateChat.js   Private messages, delivered and seen
sockets/presence.js      Online users and typing
sockets/limits.js        Message checks and limits
routes/auth.js           Register and login routes
middleware/auth.js       JWT check for HTTP routes (not used by any route yet)
config/db.js             PostgreSQL connection
config/schema.js         Tables, created when the server starts
scripts/init_db.js       Creates the tables by hand (optional)
public/login.html        Login and sign-up page
public/login.js          Login and sign-up code
public/index.html        Chat page
public/chat.js           Browser-side chat code
public/style.css         Styles for both pages
public/fonts/            Public Sans font (SIL Open Font License)
Dockerfile               Container image
```

## Local Setup

You need Node.js 20 or newer and a PostgreSQL database that accepts SSL connections with a trusted certificate, such as Neon.

1. Clone the repository and install the dependencies:
   ```bash
   git clone https://github.com/rajeetvk/nexus-chat.git
   cd nexus-chat
   npm install
   ```
2. Create a `.env` file in the root directory:
   ```env
   PORT=9000
   DATABASE_URL=postgresql://your_user:your_password@endpoint.neon.tech/dbname?sslmode=require
   JWT_SECRET=your_super_secret_key
   ```
   | Variable | Needed | Meaning |
   | --- | --- | --- |
   | `DATABASE_URL` | Yes | PostgreSQL connection string |
   | `JWT_SECRET` | Yes | Secret used to sign tokens. The server does not start without it. Use a long random value |
   | `PORT` | No | Defaults to 9000 |
   | `TRUST_PROXY` | No | Number of proxies in front of the app. Defaults to 3 on Render and 0 elsewhere |
3. Start the server. It creates the tables by itself:
   ```bash
   node index.js
   ```
4. Open `http://localhost:9000`.

## Docker Setup

Create the `.env` file first (steps 1 and 2 above), then:

```bash
docker build -t realtime-chat .
docker run -p 9000:9000 --env-file .env realtime-chat
```

Open `http://localhost:9000`.

## API

| Method | Route | Body | Result |
| --- | --- | --- | --- |
| POST | `/auth/register` | `username`, `password` | Creates a user |
| POST | `/auth/login` | `username`, `password` | Returns a JWT and the username |

### Socket events

Connect with the token: `io({ auth: { token } })`.

Every message carries a `clientId`, a UUID made by the browser, so a resent message is saved only once.

| Client to server | Data | Answer |
| --- | --- | --- |
| `chat message` | `{ text, clientId }` | `{ message }` or `{ error }` |
| `private message` | `{ to, text, clientId }` | `{ message }` or `{ error }` |
| `open conversation` | `{ username }` | `{ messages }` or `{ error }` |
| `delivered` | `{ upToId }` | none |
| `seen` | `{ username, upToId }` | none |
| `typing`, `stop typing` | username, or `null` for the global chat | none |

| Server to client | Data |
| --- | --- |
| `chat history` | the newest 50 global messages |
| `conversations` | list of `{ username, lastId, unread }` |
| `chat message` | `{ id, from, text, clientId, createdAt }` |
| `private message` | the same, plus `to` and `status` |
| `message status` | `{ username, status, upToId }` |
| `conversation seen` | `{ username }`, for your other tabs |
| `online users` | list of usernames |
| `user typing`, `user stopped typing` | `{ from, isPrivate }` |

## Architecture Overview

One Node.js process serves the pages, handles login over HTTP, and keeps the Socket.IO connections open.

* **Global message:** saved in PostgreSQL first, then broadcast with `io.emit`.
* **Private message:** saved first, then sent to every open tab of both people. If the receiver is offline, it waits in the database.
* **Delivered and seen:** the receiver's browser reports the newest id it received, and the newest id shown while the chat is open and the tab is visible. One report covers all earlier messages.
* **Identity:** the username comes from the verified JWT, not from the message, so a client cannot send as someone else.

## Security

* **Sign-up rules:** usernames are 3 to 20 letters, numbers or underscores. Passwords are 8 to 72 characters.
* **Login limits:** 10 wrong passwords per username and IP address, and 100 login or register requests per IP address, every 15 minutes.
* **Message limits:** 2,000 characters per message, and 10 messages per user every 10 seconds.
* **Login answers:** an unknown username and a wrong password get the same reply.
* **User text** is shown as plain text, so it cannot run as HTML.
* **Database:** the server certificate is verified, and values are passed as SQL parameters.
* **Container:** runs as a non-root user.

## Known Limitations
* Online users and rate limits are kept in the memory of one process, so the app runs as a single instance and limits reset on restart.
* A chat shows its newest 50 messages. Older ones are stored, but there is no way to load them yet.
* You can start a private chat only with someone who is online. After that, you can also write to them while they are offline.
* Messages that are still waiting to be sent are lost if you close or refresh the page.
* There are no automated tests yet.
