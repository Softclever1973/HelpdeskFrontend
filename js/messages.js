// Draws the bubbles in the chat area.
// marked and DOMPurify come from the CDN <script> tags in index.html (globals).

import { getVideoIds } from './api.js';
import { embedVideos, textWithVideoLinks } from './videos.js';

const chat = document.getElementById('chat');

// Catalog video IDs: loaded at startup, and again when an answer starts while the list is still empty
let videoIds = new Set();
const loadVideoIds = () => getVideoIds().then(ids => { videoIds = ids; });
loadVideoIds();
const empty = document.getElementById('empty');

const TYPING_DOTS = '<span></span><span></span><span></span>';
const TOOL_LABELS = {
    consultar_parametros: 'Consultando parâmetros',
    consultar_permissoes: 'Consultando permissões',
    buscar_casos: 'Buscando casos parecidos',
    consultar_rejeicao: 'Consultando rejeições',
    buscar_videos: 'Buscando vídeos',
};

// Incremental Markdown: one wrapper per top-level block (paragraph, list, table...).
// A block followed by another one is finished: it is never redrawn, so a video player
// inside it keeps playing while the rest of the answer streams in.
// Only the last block, still growing, is redrawn. `final`: the text is complete.
function renderMarkdownInto(container, text, final) {
    const tokens = marked.lexer(text);
    const blocks = tokens.filter(t => t.type !== 'space');
    const kept = [...container.children];

    // Keep the blocks whose source didn't change; drop everything from the first difference on
    let same = 0;
    while (same < blocks.length && kept[same]?.mdRaw === blocks[same].raw) same++;
    for (const node of [...container.childNodes].slice(same)) node.remove();

    for (const token of blocks.slice(same)) {
        const list = [token];
        list.links = tokens.links;                  // reference-style links need the whole document's list
        const wrapper = document.createElement('div');
        wrapper.className = 'md-block';
        wrapper.mdRaw = token.raw;
        wrapper.innerHTML = DOMPurify.sanitize(marked.parser(list));
        container.append(wrapper);
    }

    // Players go only into finished blocks (all of them once the answer is complete)
    if (!videoIds.size) return;
    const finished = final ? container.children.length : container.children.length - 1;
    for (const wrapper of [...container.children].slice(0, finished)) {
        if (wrapper.videosDone) continue;
        embedVideos(wrapper, videoIds);
        wrapper.videosDone = true;
    }
}

// Switches the bubble between a plain answer and the two support blocks
function setLayout(bubble, layout) {
    if (bubble.dataset.layout === layout) return;
    bubble.replaceChildren();
    bubble.dataset.layout = layout;
    bubble.classList.toggle('has-blocks', layout === 'blocks');
}

// Support mode: the answer comes as <client_reply>...</client_reply><internal_notes>...</internal_notes>.
// Works on partial text too (while streaming, a block may not be closed yet).
function splitBlocks(text) {
    const clean = text.replace(/<[^>]*$/, '');       // drop a tag that is still arriving ("<client_re")
    const grab = tag => clean.match(new RegExp(`<${tag}>([\\s\\S]*?)(?:</${tag}>|$)`))?.[1].trim() ?? null;
    const client = grab('client_reply');
    const internal = grab('internal_notes');
    return client === null && internal === null ? null : { client, internal };
}

// Creates (once) or updates one support block; the client block always comes first
function syncBlock(bubble, kind, title, body, withCopy, final) {
    let section = bubble.querySelector(`:scope > .${kind}`);
    if (!body) {
        section?.remove();
        return;
    }
    if (!section) {
        section = document.createElement('section');
        section.className = `block ${kind}`;
        const copy = withCopy ? '<button type="button" class="link copy">Copiar</button>' : '';
        section.innerHTML = `<header class="block-header"><span>${title}</span>${copy}</header><div class="block-body"></div>`;
        if (kind === 'client-block') bubble.prepend(section);
        else bubble.append(section);
    }
    renderMarkdownInto(section.querySelector('.block-body'), body, final);
}

// Plain answer (client mode) or the two blocks (support mode).
// In client mode the blocks are never drawn: if the AI used the tags anyway,
// only the text meant for the client is shown, as a plain answer.
function renderAnswer(bubble, text, audience, final = false) {
    const blocks = splitBlocks(text);
    if (!blocks || audience === 'client') {
        setLayout(bubble, 'plain');
        renderMarkdownInto(bubble, blocks ? (blocks.client ?? blocks.internal ?? '') : text, final);
        return;
    }
    setLayout(bubble, 'blocks');
    syncBlock(bubble, 'client-block', 'Para enviar ao cliente', blocks.client, true, final);
    syncBlock(bubble, 'internal-block', 'Notas internas (só suporte)', blocks.internal, false, final);
}

// One listener per bubble handles every "Copiar" button, even after re-renders
function enableCopy(bubble) {
    bubble.addEventListener('click', async e => {
        const button = e.target.closest('.copy');
        if (!button) return;
        const text = textWithVideoLinks(button.closest('.block').querySelector('.block-body'));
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
    if (!videoIds.size) loadVideoIds();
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
            delete bubble.dataset.layout;           // the next render starts the layout again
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
            renderAnswer(bubble, answer.response, audience, true);
            if (answer.tools?.length) msg.append(createToolTags(answer.tools));
            if (stick) scrollToBottom();
            // If the catalog arrived only now, a second pass adds the players (finished blocks are kept)
            if (!videoIds.size) loadVideoIds().then(() => renderAnswer(bubble, answer.response, audience, true));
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
