// Entry point: keeps the conversation state and wires up the form and buttons.

import { askClaude } from './api.js';
import { addQuestion, addError, startAnswer, clearChat } from './messages.js';
import { openReview, closeReview } from './review.js';

const composer = document.getElementById('composer');
const input = document.getElementById('question');
const sendBtn = document.getElementById('send');
const finishBtn = document.getElementById('finishChat');
const newChatBtn = document.getElementById('newChat');
const audienceBox = document.getElementById('audience');

const MAX_INPUT_HEIGHT = 200;
const AUDIENCE_KEY = 'helpdesk.audience';
const IDLE_MINUTES = 10;
const PLACEHOLDER = input.placeholder;

let history = [];   // [{ role, content }] — sent in full to the backend on every question
let turns = [];     // [{ q, response, usage, tools, version }] — one per answered question, for the review
let busy = false;   // waiting for an answer
let state = 'chatting';     // 'chatting' | 'reviewing' | 'done'
let idleTimer = null;

function autoResize() {
    input.style.height = 'auto';
    input.style.height = Math.min(input.scrollHeight, MAX_INPUT_HEIGHT) + 'px';
    input.style.overflowY = input.scrollHeight > MAX_INPUT_HEIGHT ? 'auto' : 'hidden';
}

// Who the AI is talking to: 'client' or 'support'.
// TESTING ONLY: once there is a login, the server must take this from the session,
// never from the browser (a client could just send 'support').
const getAudience = () => audienceBox.querySelector('input:checked').value;

function restoreAudience() {
    try {
        const saved = localStorage.getItem(AUDIENCE_KEY);
        const option = audienceBox.querySelector(`input[value="${saved}"]`);
        if (option) option.checked = true;
    } catch { /* storage blocked: keep the default */ }
}

// Enables/disables the controls according to the current state
function updateControls() {
    const chatting = state === 'chatting';
    audienceBox.disabled = history.length > 0 || busy || !chatting;   // locked once the conversation starts
    input.disabled = !chatting;
    sendBtn.disabled = !chatting || busy;
    finishBtn.disabled = !chatting || busy || !turns.length;
    input.placeholder = {
        chatting: PLACEHOLDER,
        reviewing: 'Avalie a conversa ou volte a ela para continuar.',
        done: 'Conversa finalizada. Clique em "Nova conversa".',
    }[state];
}

// Restarts the 10-minute countdown; only runs while there is something to review
function resetIdleTimer() {
    clearTimeout(idleTimer);
    if (state !== 'chatting' || busy || !turns.length) return;
    idleTimer = setTimeout(
        () => finishChat(`Conversa encerrada após ${IDLE_MINUTES} minutos sem atividade.`),
        IDLE_MINUTES * 60 * 1000,
    );
}

function buildReviewPayload() {
    const last = turns.at(-1);
    return {
        audience: getAudience(),
        q: last.q,
        response: last.response,
        history: history.slice(0, -2),                    // everything before the last question/answer
        usage: turns.flatMap(t => [].concat(t.usage)),
        tools: turns.flatMap(t => t.tools ?? []),
        version: last.version,                             // instructions + base + code that produced the reviewed answer
    };
}

function finishChat(reason = '') {
    if (state !== 'chatting' || busy || !turns.length) return;
    clearTimeout(idleTimer);
    state = 'reviewing';
    updateControls();

    openReview({
        reason,
        payload: buildReviewPayload(),
        onCancel: () => {
            state = 'chatting';
            updateControls();
            resetIdleTimer();
            input.focus();
        },
        onSaved: () => {
            state = 'done';
            updateControls();
        },
        onRestart: startNewChat,
    });
}

function startNewChat() {
    clearTimeout(idleTimer);
    closeReview();
    history = [];
    turns = [];
    state = 'chatting';
    clearChat();
    updateControls();
    input.focus();
}

async function send() {
    const q = input.value.trim();
    if (!q || busy || state !== 'chatting') return;   // the server enforces the conversation size limit

    busy = true;
    clearTimeout(idleTimer);
    updateControls();
    input.value = '';
    autoResize();
    addQuestion(q);

    history.push({ role: 'user', content: q });
    const audience = getAudience();
    const answer = startAnswer(audience);

    try {
        const data = await askClaude(history, audience, {
            onText: answer.appendText,
            onTool: answer.showTool,
        });
        history.push({ role: 'assistant', content: data.response });
        turns.push({ q, response: data.response, usage: data.usage, tools: data.tools ?? [], version: data.version });
        answer.finish(data);
    } catch (error) {
        answer.remove();
        history.pop();                        // drop the unanswered question (keeps user/assistant alternating)
        addError(error.message);
        if (!input.value) {
            input.value = q;                  // put the question back so it can be retried
            autoResize();
        }
    } finally {
        busy = false;
        updateControls();
        resetIdleTimer();
        input.focus();
    }
}

composer.addEventListener('submit', e => {
    e.preventDefault();
    send();
});

input.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        send();
    }
});

input.addEventListener('input', () => {
    autoResize();
    resetIdleTimer();                         // typing counts as activity
});

finishBtn.addEventListener('click', () => finishChat());

audienceBox.addEventListener('change', () => {
    try { localStorage.setItem(AUDIENCE_KEY, getAudience()); } catch { /* not important */ }
    input.focus();
});

newChatBtn.addEventListener('click', () => {
    if (busy) return;
    if (turns.length && state !== 'done' &&
        !confirm('Começar uma nova conversa sem avaliar a atual?')) return;
    startNewChat();
});

restoreAudience();
autoResize();
updateControls();
input.focus();
