import type { ScoreValue } from "@/bindings";
import type { BlunderCategory } from "./classify";
import { tacticInLine } from "./tactics";

export { moveTheme } from "./tactics";

/**
 * Lichess puzzle themes to practice for each mistake cause, best match first.
 * Names match the `themes` table of the Lichess puzzle database.
 */
export const CATEGORY_THEMES: Record<BlunderCategory, string[]> = {
    missed_mate: ["mateIn2", "mateIn1", "mateIn3"],
    allowed_mate: ["mateIn2", "backRankMate", "defensiveMove"],
    hung_piece: ["hangingPiece"],
    missed_threat: ["defensiveMove", "hangingPiece"],
    allowed_fork: ["fork"],
    allowed_tactic: ["pin", "skewer", "discoveredAttack"],
    missed_tactic: ["fork", "pin", "discoveredAttack", "hangingPiece"],
    king_safety: ["exposedKing", "kingsideAttack", "defensiveMove"],
    opening: ["opening"],
    endgame: ["endgame", "rookEndgame", "pawnEndgame"],
    other: ["quietMove", "advantage"],
};

export const THEME_DESCRIPTIONS: Record<string, string> = {
    hangingPiece: "Spot pieces that can be taken for free.",
    defensiveMove: "Find the move that holds a threatened position.",
    fork: "One piece attacks two targets.",
    pin: "A piece cannot move without exposing a more valuable one behind it.",
    skewer: "A valuable piece is attacked and must move, exposing one behind it.",
    discoveredAttack: "Moving one piece opens an attack by another.",
    backRankMate: "Mate on the back rank behind your own pawns.",
    mateIn1: "Checkmate in one move.",
    mateIn2: "Checkmate in two moves.",
    mateIn3: "Checkmate in three moves.",
    mateIn4: "Checkmate in four moves.",
    mateIn5: "Checkmate in five or more moves.",
    endgame: "Few pieces left: technique and calculation.",
    rookEndgame: "Rook endgames.",
    pawnEndgame: "King and pawn endgames.",
    quietMove: "The best move is not a check or capture.",
    exposedKing: "Attack a king with weak pawn cover.",
    kingsideAttack: "Attacks against the castled king.",
    opening: "Tactics from the first moves of the game.",
    advantage: "Convert or keep a winning position.",
};

function mateTheme(score: ScoreValue): string | null {
    if (score.type !== "mate" || score.value === 0) return null;
    return `mateIn${Math.min(Math.abs(score.value), 5)}`;
}

export interface ThemeInput {
    category: BlunderCategory;
    fenBefore: string;
    bestPv: string[];
    /** Position after the played move. */
    fenAfter: string | null;
    replyPv: string[];
    scoreBefore: ScoreValue;
    scoreAfter: ScoreValue;
}

/** The single most specific puzzle theme for a mistake, or null to use the category default. */
export function detectBlunderTheme(input: ThemeInput): string | null {
    switch (input.category) {
        case "missed_mate":
            return mateTheme(input.scoreBefore);
        case "allowed_mate":
            return mateTheme(input.scoreAfter);
        case "hung_piece":
            return "hangingPiece";
        case "missed_threat":
            return "defensiveMove";
        case "allowed_fork":
            return "fork";
        case "allowed_tactic":
            return input.fenAfter
                ? (tacticInLine(input.fenAfter, input.replyPv)?.theme ?? null)
                : null;
        case "missed_tactic":
            return tacticInLine(input.fenBefore, input.bestPv)?.theme ?? null;
        case "king_safety":
            return "exposedKing";
        default:
            return null;
    }
}

export interface ThemeRecommendation {
    theme: string;
    /** Number of mistakes pointing at this theme (fractional when a mistake has several). */
    weight: number;
    categories: BlunderCategory[];
}

/**
 * Ranks puzzle themes by how many of the player's mistakes they address.
 * Each mistake counts once, split across its themes. Themes missing from
 * `available` (the puzzle database's theme list) are skipped.
 */
export function recommendThemes(
    blunders: { category: BlunderCategory; theme?: string | null }[],
    available?: string[],
): ThemeRecommendation[] {
    const allowed = available ? new Set(available) : null;
    const map = new Map<string, { weight: number; categories: Set<BlunderCategory> }>();
    for (const b of blunders) {
        let themes = b.theme ? [b.theme] : CATEGORY_THEMES[b.category];
        if (allowed) {
            themes = themes.filter((t) => allowed.has(t));
            if (themes.length === 0) {
                themes = CATEGORY_THEMES[b.category].filter((t) => allowed.has(t));
            }
        }
        if (themes.length === 0) continue;
        for (const t of themes) {
            const entry = map.get(t) ?? { weight: 0, categories: new Set() };
            entry.weight += 1 / themes.length;
            entry.categories.add(b.category);
            map.set(t, entry);
        }
    }
    return Array.from(map.entries())
        .map(([theme, e]) => ({
            theme,
            weight: Math.round(e.weight * 10) / 10,
            categories: Array.from(e.categories),
        }))
        .sort((a, b) => b.weight - a.weight);
}
