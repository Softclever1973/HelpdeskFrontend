// Draws the bubbles in the chat area.
// marked and DOMPurify come from the CDN <script> tags in index.html (globals).

const chat = document.getElementById('chat');
const empty = document.getElementById('empty');

const TYPING_DOTS = '<span></span><span></span><span></span>';
const TOOL_LABELS = {
    consultar_parametros: 'Consultando parâmetros',
    consultar_permissoes: 'Consultando permissões',
    buscar_casos: 'Buscando casos parecidos',
    consultar_rejeicao: 'Consultando rejeições',
};

const renderMarkdown = text => DOMPurify.sanitize(marked.parse(text));

// Support mode: the answer comes as <client_reply>...</client_reply><internal_notes>...</internal_notes>.
// Works on partial text too (while streaming, a block may not be closed yet).
function splitBlocks(text) {
    const clean = text.replace(/<[^>]*$/, '');       // drop a tag that is still arriving ("<client_re")
    const grab = tag => clean.match(new RegExp(`<${tag}>([\\s\\S]*?)(?:</${tag}>|$)`))?.[1].trim() ?? null;
    const client = grab('client_reply');
    const internal = grab('internal_notes');
    return client === null && internal === null ? null : { client, internal };
}

function renderBlock(kind, title, body, withCopy) {
    const copy = withCopy ? '<button type="button" class="link copy">Copiar</button>' : '';
    return `<section class="block ${kind}">
        <header class="block-header"><span>${title}</span>${copy}</header>
        <div class="block-body">${renderMarkdown(body)}</div>
    </section>`;
}

// Plain answer (client mode) or the two blocks (support mode).
// In client mode the blocks are never drawn: if the AI used the tags anyway,
// only the text meant for the client is shown, as a plain answer.
function renderAnswer(bubble, text, audience) {
    const blocks = splitBlocks(text);
    if (blocks && audience === 'client') {
        bubble.classList.remove('has-blocks');
        bubble.innerHTML = renderMarkdown(blocks.client ?? blocks.internal ?? '');
        return;
    }
    bubble.classList.toggle('has-blocks', Boolean(blocks));
    if (!blocks) {
        bubble.innerHTML = renderMarkdown(text);
        return;
    }
    let html = '';
    if (blocks.client) html += renderBlock('client-block', 'Para enviar ao cliente', blocks.client, true);
    if (blocks.internal) html += renderBlock('internal-block', 'Notas internas (só suporte)', blocks.internal, false);
    bubble.innerHTML = html;
}

// One listener per bubble handles every "Copiar" button, even after re-renders
function enableCopy(bubble) {
    bubble.addEventListener('click', async e => {
        const button = e.target.closest('.copy');
        if (!button) return;
        const text = button.closest('.block').querySelector('.block-body').innerText.trim();
        try {
            await navigator.clipboard.writeText(text);
            button.textContent = 'Copiado!';
        } catch {
            button.textContent = 'Não foi possível copiar';
        }
        setTimeout(() => { button.textContent = 'Copiar'; }, 2000);
    });
}
const isNearBottom = () => chat.scrollHeight - chat.scrollTop - chat.clientHeight < 80;
const scrollToBottom = () => { chat.scrollTop = chat.scrollHeight; };

export function appendToChat(element) {
    empty.hidden = true;
    chat.append(element);
    scrollToBottom();
}

function createMessage(type) {
    const msg = document.createElement('div');
    msg.className = `msg ${type}`;
    const bubble = document.createElement('div');
    bubble.className = 'bubble';
    msg.append(bubble);
    return { msg, bubble };
}

export function addQuestion(text) {
    const { msg, bubble } = createMessage('user');
    bubble.textContent = text;          // textContent: user text never becomes HTML
    appendToChat(msg);
}

export function addError(text) {
    const { msg, bubble } = createMessage('error');
    bubble.textContent = text;
    appendToChat(msg);
}

function createToolTags(tools) {
    const meta = document.createElement('div');
    meta.className = 'meta';
    meta.append('Consultou:');
    for (const name of new Set(tools.map(t => t.name))) {
        const tag = document.createElement('span');
        tag.className = 'tag';
        tag.textContent = name;
        meta.append(tag);
    }
    return meta;
}

// Creates an answer bubble that fills in while the text streams.
// Starts with the "thinking" dots; returns functions to update it.
export function startAnswer(audience) {
    const { msg, bubble } = createMessage('assistant typing');
    bubble.innerHTML = TYPING_DOTS;
    bubble.setAttribute('aria-label', 'Pensando...');
    const status = document.createElement('div');
    status.className = 'status';
    status.hidden = true;
    msg.append(status);
    appendToChat(msg);
    enableCopy(bubble);

    let text = '';
    let frame = 0;

    // Re-render at most once per screen frame, not once per received piece
    const render = () => {
        frame = 0;
        const stick = isNearBottom();   // only follow the text if the user hasn't scrolled up
        renderAnswer(bubble, text, audience);
        if (stick) scrollToBottom();
    };

    return {
        appendText(piece) {
            if (!text) {
                msg.classList.remove('typing');
                bubble.removeAttribute('aria-label');
                status.hidden = true;
            }
            text += piece;
            if (!frame) frame = requestAnimationFrame(render);
        },

        // Text written before a tool call is not part of the final answer,
        // so it is cleared and the dots come back with a status line.
        showTool(name) {
            cancelAnimationFrame(frame);
            frame = 0;
            text = '';
            msg.classList.add('typing');
            bubble.classList.remove('has-blocks');
            bubble.innerHTML = TYPING_DOTS;
            status.textContent = `${TOOL_LABELS[name] ?? 'Consultando'}...`;
            status.hidden = false;
        },

        // answer: { response, tools } — the server's final version replaces the streamed text
        finish(answer) {
            cancelAnimationFrame(frame);
            const stick = isNearBottom();
            msg.classList.remove('typing');
            bubble.removeAttribute('aria-label');
            status.remove();
            renderAnswer(bubble, answer.response, audience);
            if (answer.tools?.length) msg.append(createToolTags(answer.tools));
            if (stick) scrollToBottom();
        },

        remove() {
            cancelAnimationFrame(frame);
            msg.remove();
        },
    };
}

export function clearChat() {
    chat.replaceChildren(empty);        // removes everything except the welcome text
    empty.hidden = false;
}
