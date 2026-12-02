// Talks to the backend. Only this file knows the URLs and the fetch details.

async function post(url, body) {
    try {
        return await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
        });
    } catch {
        throw new Error('Sem conexão com o servidor.');
    }
}

async function readJSON(res) {
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error ?? 'Não foi possível concluir agora.');
    return data;
}

// The server streams NDJSON: one JSON event per line.
//   { type: 'text', text }   piece of the answer
//   { type: 'tool', name }   a tool is being called
//   { type: 'done', ... }    final { response, usage, tools, stopReason }
//   { type: 'error', error }
async function readEvents(res, { onText, onTool }) {
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = '';
    let result = null;

    try {
        while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += value;
            const lines = buffer.split('\n');
            buffer = lines.pop();               // the last piece may be an incomplete line

            for (const line of lines) {
                if (!line.trim()) continue;
                const event = JSON.parse(line);
                if (event.type === 'text') onText?.(event.text);
                else if (event.type === 'tool') onTool?.(event.name);
                else if (event.type === 'error') throw new Error(event.error);
                else if (event.type === 'done') result = event;
            }
        }
    } catch (error) {
        if (error instanceof TypeError) throw new Error('A conexão caiu durante a resposta.');
        throw error;
    }

    if (!result) throw new Error('A resposta foi interrompida.');
    return result;
}

// messages:  [{ role: 'user' | 'assistant', content }], ending with 'user'
// audience:  'client' | 'support'
// callbacks: { onText(text), onTool(name) } — called while the answer streams in
export async function askClaude(messages, audience, callbacks = {}) {
    const res = await post('/askclaude', { messages, audience });
    const streaming = res.ok && res.headers.get('Content-Type')?.includes('ndjson');
    return streaming ? readEvents(res, callbacks) : readJSON(res);   // readJSON: non-streaming backend
}

// IDs of the catalog videos (the only ones the chat shows as a player).
// Kept once loaded; an empty or failed answer is not kept, so the next call tries again
// (e.g. the page was opened while the server was down or still without the route).
let videoIds = null;
export async function getVideoIds() {
    if (videoIds) return videoIds;
    try {
        const res = await fetch('/videos', { cache: 'no-store' });
        const ids = res.ok ? await res.json() : [];
        const set = new Set(Array.isArray(ids) ? ids : []);
        if (set.size) videoIds = set;
        return set;
    } catch {
        return new Set();
    }
}

export async function saveReview(review) {
    return readJSON(await post('/review', review));
}
