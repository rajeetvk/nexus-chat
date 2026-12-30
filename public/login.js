const byId = (id) => document.getElementById(id);
const username = byId('username');
const password = byId('password');
const submit = byId('submit');
const notice = byId('notice');

let isNew = false; // false: log in, true: create an account

function showNotice(text, isGood = false) {
    notice.textContent = text;
    notice.className = isGood ? 'notice good' : 'notice';
    notice.hidden = !text;
}

function showForm(createAccount) {
    isNew = createAccount;
    byId('heading').textContent = isNew ? 'Create an account' : 'Log in';
    document.title = `${isNew ? 'Create an account' : 'Log in'} - Nexus Chat`;
    submit.textContent = isNew ? 'Create account' : 'Log in';
    byId('switch-text').textContent = isNew ? 'Already have an account?' : 'New to Nexus Chat?';
    byId('switch').textContent = isNew ? 'Log in' : 'Create an account';
    byId('username-hint').hidden = byId('password-hint').hidden = !isNew;
    password.autocomplete = isNew ? 'new-password' : 'current-password';
    password.value = '';
    showNotice('');
}

async function post(url) {
    const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: username.value, password: password.value })
    });
    return { ok: response.ok, data: await response.json() };
}

byId('account-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    submit.disabled = true;
    showNotice('');
    try {
        const { ok, data } = await post(isNew ? '/auth/register' : '/auth/login');
        if (!ok) {
            showNotice(data.error);
        } else if (isNew) {
            showForm(false);
            showNotice('Your account is ready. Log in to start chatting.', true);
            password.focus();
        } else {
            sessionStorage.setItem('chat_token', data.token);
            sessionStorage.setItem('chat_username', data.username);
            window.location.href = '/index.html';
        }
    } catch {
        showNotice('Could not reach the server. Check your connection and try again.');
    }
    submit.disabled = false;
});

byId('switch').addEventListener('click', () => {
    showForm(!isNew);
    username.focus();
});

byId('show-password').addEventListener('change', (event) => {
    password.type = event.target.checked ? 'text' : 'password';
});
