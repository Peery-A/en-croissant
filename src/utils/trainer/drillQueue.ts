import { effectiveCategory, type TrainerBlunder } from "./blunders";
import { type Card, isDue } from "./srs";

export interface DrillFilter {
    category: string;
    side: "all" | "white" | "black";
    includeNotDue: boolean;
}

export function matchesFilter(b: TrainerBlunder, filter: Omit<DrillFilter, "includeNotDue">) {
    return (
        (filter.category === "all" || effectiveCategory(b) === filter.category) &&
        (filter.side === "all" || b.userColor === filter.side)
    );
}

/**
 * Mistake ids for a drill session: matching mistakes that are due (or all of
 * them with `includeNotDue`), most overdue first, then the biggest mistakes.
 */
export function buildDrillQueue(
    blunders: TrainerBlunder[],
    cards: Record<string, Card>,
    filter: DrillFilter,
    now: number,
): string[] {
    return blunders
        .filter((b) => matchesFilter(b, filter))
        .filter((b) => filter.includeNotDue || isDue(cards[b.id], now))
        .sort((a, b) => {
            const da = cards[a.id]?.due ?? 0;
            const db = cards[b.id]?.due ?? 0;
            return da - db || b.winDrop - a.winDrop;
        })
        .map((b) => b.id);
}

/** Due counts per cause (effective category), for the drill launcher. */
export function dueCounts(
    blunders: TrainerBlunder[],
    cards: Record<string, Card>,
    side: DrillFilter["side"],
    now: number,
): { total: number; due: number; byCategory: Record<string, { total: number; due: number }> } {
    const byCategory: Record<string, { total: number; due: number }> = {};
    let total = 0;
    let due = 0;
    for (const b of blunders) {
        if (side !== "all" && b.userColor !== side) continue;
        const c = effectiveCategory(b);
        const entry = (byCategory[c] ??= { total: 0, due: 0 });
        const isItDue = isDue(cards[b.id], now);
        entry.total++;
        total++;
        if (isItDue) {
            entry.due++;
            due++;
        }
    }
    return { total, due, byCategory };
}
