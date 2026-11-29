/**
 * Leitner-box spaced repetition. A correct answer moves a card up one box;
 * a wrong answer sends it back to box 0. Each box has a review interval.
 */

export const BOX_INTERVAL_DAYS = [0, 1, 3, 7, 14, 30, 60];
const DAY_MS = 24 * 60 * 60 * 1000;

export interface Card {
    box: number;
    /** Epoch ms when the card is next due. */
    due: number;
    attempts: number;
    correct: number;
    lastReviewed: number | null;
}

export function newCard(now: number): Card {
    return { box: 0, due: now, attempts: 0, correct: 0, lastReviewed: null };
}

export function reviewCard(card: Card, correct: boolean, now: number): Card {
    const box = correct ? Math.min(card.box + 1, BOX_INTERVAL_DAYS.length - 1) : 0;
    // A wrong answer comes back in 10 minutes, within the same session.
    const delay = correct ? BOX_INTERVAL_DAYS[box] * DAY_MS : 10 * 60 * 1000;
    return {
        box,
        due: now + delay,
        attempts: card.attempts + 1,
        correct: card.correct + (correct ? 1 : 0),
        lastReviewed: now,
    };
}

export function isDue(card: Card | undefined, now: number): boolean {
    return !card || card.due <= now;
}

/** Cards a player has answered correctly at least 3 times in a row reach box 3+. */
export function isLearned(card: Card | undefined): boolean {
    return !!card && card.box >= 3;
}
