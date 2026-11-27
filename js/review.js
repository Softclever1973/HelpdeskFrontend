// The end-of-conversation review card ("Avaliar conversa").

import { saveReview } from './api.js';
import { appendToChat } from './messages.js';

const reviewTemplate = document.getElementById('reviewTemplate');
let currentCard = null;

// reason:    optional text shown above the form (e.g. closed for inactivity)
// payload:   what goes to /review besides the rating and notes
// onCancel:  user went back to the conversation
// onSaved:   review stored
// onRestart: user clicked "Começar nova conversa"
export function openReview({ reason, payload, onCancel, onSaved, onRestart }) {
    if (currentCard) return;

    const card = reviewTemplate.content.firstElementChild.cloneNode(true);
    const form = card.querySelector('.panel');
    const saveBtn = form.querySelector('.btn');
    const saved = card.querySelector('.saved');
    const reasonText = card.querySelector('.reason');

    if (reason) {
        reasonText.textContent = reason;
        reasonText.hidden = false;
    }

    form.querySelector('.cancel').addEventListener('click', () => {
        closeReview();
        onCancel();
    });

    card.querySelector('.restart').addEventListener('click', onRestart);

    form.addEventListener('submit', async e => {
        e.preventDefault();
        const review = form.querySelector('input:checked')?.value;
        if (!review) {
            alert('Escolha uma avaliação.');
            return;
        }

        saveBtn.disabled = true;
        try {
            await saveReview({
                ...payload,
                review,
                obs: form.querySelector('.notes').value,
            });
            form.remove();
            saved.hidden = false;
            onSaved();
        } catch (error) {
            alert(error.message);
        } finally {
            saveBtn.disabled = false;
        }
    });

    currentCard = card;
    appendToChat(card);
}

export function closeReview() {
    currentCard?.remove();
    currentCard = null;
}
