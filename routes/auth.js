const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { rateLimit, ipKeyGenerator } = require('express-rate-limit');
const db = require('../config/db');

const USERNAME_RULE = /^[A-Za-z0-9_]{3,20}$/;

const WINDOW = 15 * 60 * 1000; // 15 minutes
const tooMany = { error: "Too many attempts. Please try again in 15 minutes." };

// At most 100 login or register requests from one IP address
router.use(rateLimit({ windowMs: WINDOW, limit: 100, message: tooMany }));

// At most 10 wrong passwords for one username from one IP address
const loginLimiter = rateLimit({
    windowMs: WINDOW,
    limit: 10,
    skipSuccessfulRequests: true,
    keyGenerator: (req) => `${ipKeyGenerator(req.ip)}|${String(req.body?.username).toLowerCase()}`,
    message: tooMany
});

// Hash of a random value, compared when the username does not exist
const DUMMY_HASH = bcrypt.hashSync(crypto.randomBytes(16).toString('hex'), 10);



// 1. USER REGISTRATION

router.post('/register', async (req, res) => {
    try {
        const { username, password } = req.body || {};
        if (!username || !password) return res.status(400).json({ error: "Please provide username and password" });
        if (typeof username !== 'string' || !USERNAME_RULE.test(username)) {
            return res.status(400).json({ error: "Username must be 3 to 20 letters, numbers or underscores" });
        }
        // bcrypt only reads the first 72 bytes of a password
        if (typeof password !== 'string' || password.length < 8 || Buffer.byteLength(password) > 72) {
            return res.status(400).json({ error: "Password must be 8 to 72 characters" });
        }

        // Check if user already exists. Ignore case, so "ASHA" cannot copy "asha"
        const userExists = await db.any('SELECT id FROM users WHERE LOWER(username) = LOWER($1)', [username]);
        if (userExists.length > 0) {
            return res.status(400).json({ error: "Username already taken.Try another one." });
        }
        const salt = await bcrypt.genSalt(10);
        const hashedpassword = await bcrypt.hash(password, salt);
        const newUser = await db.one('INSERT INTO users (username,password) VALUES ($1,$2) RETURNING id,username', [username, hashedpassword]);

        res.status(201).json({ message: "User registered successfully", user: newUser });

    }
    catch (error) {
        // 23505 = unique value already exists (two sign-ups at the same moment)
        if (error.code === '23505') {
            return res.status(400).json({ error: "Username already taken.Try another one." });
        }
        console.error(error);
        res.status(500).json({ error: "Server Error while registration" });
    }
})


// 2. USER LOGIN

router.post('/login', loginLimiter, async (req, res) => {
    try {
        const { username, password } = req.body || {};
        if (typeof username !== 'string' || typeof password !== 'string') {
            return res.status(400).json({ error: "Please provide username and password" });
        }
        const user = await db.oneOrNone('SELECT * FROM users WHERE username=$1', [username]);

        // Always run bcrypt and send one message, so nobody can tell which usernames exist
        const ismatch = await bcrypt.compare(password, user ? user.password : DUMMY_HASH);
        if (!user || !ismatch) {
            return res.status(401).json({ error: "Invalid username or password" });
        }

        const token = jwt.sign(
            { id: user.id, username: user.username },
            process.env.JWT_SECRET,
            { expiresIn: "1h" }
        );
        res.json({ message: "Login successfully", token: token, username: user.username });

    } catch (error) {
        console.error(error);
        res.status(500).json({ error: "Server Error while login" });
    }
});

module.exports = router;
