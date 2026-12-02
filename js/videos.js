// Turns YouTube links in an answer into a video player.
// Only videos from the server's catalog (GET /videos) become a player; any other
// link stays a plain link, so a wrong link from the AI never plays a random video.

const ID_PATTERN = /^[A-Za-z0-9_-]{11}$/;

// Accepts youtube.com/watch?v=ID, youtu.be/ID and youtube.com/shorts/ID
function videoIdOf(href) {
    let url;
    try { url = new URL(href); } catch { return null; }
    const host = url.hostname.replace(/^(www|m)\./, '');
    let id = null;
    if (host === 'youtube.com' && url.pathname === '/watch') id = url.searchParams.get('v');
    else if (host === 'youtube.com' && url.pathname.startsWith('/shorts/')) id = url.pathname.split('/')[2];
    else if (host === 'youtu.be') id = url.pathname.slice(1);
    return id && ID_PATTERN.test(id) ? id : null;
}

const watchUrl = id => `https://www.youtube.com/watch?v=${id}`;

// Light preview: thumbnail + play button. The YouTube player only loads on click.
function createPreview(id, title) {
    const figure = document.createElement('figure');
    figure.className = 'video';
    figure.dataset.url = watchUrl(id);           // used by "Copiar" to copy the link, not the player

    const play = document.createElement('button');
    play.type = 'button';
    play.className = 'video-play';
    play.setAttribute('aria-label', `Assistir: ${title}`);
    const thumb = document.createElement('img');
    thumb.src = `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
    thumb.alt = '';
    thumb.loading = 'lazy';
    const icon = document.createElement('span');
    icon.className = 'video-icon';
    icon.setAttribute('aria-hidden', 'true');
    play.append(thumb, icon);

    play.addEventListener('click', () => {
        const frame = document.createElement('iframe');
        frame.src = `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0`;
        frame.title = title;
        frame.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture';
        frame.allowFullscreen = true;
        frame.referrerPolicy = 'strict-origin-when-cross-origin';
        play.replaceWith(frame);
    }, { once: true });

    const caption = document.createElement('figcaption');
    const label = document.createElement('span');
    label.textContent = title;
    const open = document.createElement('a');
    open.href = watchUrl(id);
    open.target = '_blank';
    open.rel = 'noopener noreferrer';
    open.textContent = 'Abrir no YouTube';
    caption.append(label, open);

    figure.append(play, caption);
    return figure;
}

// Title of the player:
// - [title](url): the link text;
// - "Title https://..." in the same paragraph or list item: the text around the link;
// - a bare URL alone: a generic title.
function titleOf(link) {
    const text = link.textContent.trim();
    if (text && !/^https?:\/\//.test(text)) return text;
    const block = link.closest('p, li');
    const around = block ? block.textContent.replace(link.textContent, '').replace(/[\s:–—-]+$/, '').trim() : '';
    return around && around.length <= 120 && !around.includes('\n') ? around : 'Vídeo da Soft Clever';
}

// Replaces catalog links inside `container` with previews. `allowed`: Set of catalog IDs.
// Safe to call more than once.
export function embedVideos(container, allowed) {
    if (!allowed.size) return;

    for (const link of container.querySelectorAll('a[href]')) {
        if (link.closest('.video')) continue;
        const id = videoIdOf(link.href);
        if (!id || !allowed.has(id)) continue;

        const title = titleOf(link);
        const preview = createPreview(id, title);
        const block = link.closest('p, li');
        const onlyLink = block && block.textContent.trim() === link.textContent.trim();
        if (onlyLink && block.tagName === 'P') block.replaceWith(preview);
        else if (block?.tagName === 'LI' && title !== 'Vídeo da Soft Clever') block.replaceChildren(preview);   // the title is in the caption now
        else link.replaceWith(preview);
    }
}

// Text for "Copiar": players become their link again
export function textWithVideoLinks(element) {
    const copy = element.cloneNode(true);
    for (const figure of copy.querySelectorAll('.video')) figure.replaceWith(figure.dataset.url);
    // innerText (which keeps line breaks) only works on an element in the page, so attach it off-screen
    document.body.append(copy);
    copy.style.position = 'absolute';
    copy.style.left = '-9999px';
    const text = copy.innerText;
    copy.remove();
    return text.trim();
}
