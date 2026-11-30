import { attacks, between, type Chess, type Color, isNormal, opposite, parseUci } from "chessops";
import { makeFen } from "chessops/fen";
import type { ScoreValue } from "@/bindings";
import {
    type BlunderCategory,
    capturedOn,
    forkTargets,
    isHanging,
    PIECE_VALUE,
    positionFrom,
} from "./classify";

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
    advantage: "Convert or keep a winning position.",
};

function isSlider(role: string | undefined): boolean {
    return role === "bishop" || role === "rook" || role === "queen";
}

/** Valuable enemy pieces (non-pawns, including the king) attacked from `from`. */
function valuableTargets(pos: Chess, from: number, victim: Color): number[] {
    const piece = pos.board.get(from);
    if (!piece) return [];
    const out: number[] = [];
    for (const sq of attacks(piece, from, pos.board.occupied).intersect(pos.board[victim])) {
        const role = pos.board.getRole(sq);
        if (role && role !== "pawn") out.push(sq);
    }
    return out;
}

/**
 * Fork for puzzle purposes: two or more targets the victim cannot hold, where
 * an undefended pawn also counts as long as at least one target is a piece.
 */
function isDoubleAttack(pos: Chess, from: number, attacker: Color): boolean {
    const pieces = forkTargets(pos, from, attacker);
    if (pieces.length >= 2) return true;
    if (pieces.length === 0) return false;
    const piece = pos.board.get(from);
    if (!piece) return false;
    const victim = opposite(attacker);
    const pawns = attacks(piece, from, pos.board.occupied)
        .intersect(pos.board[victim])
        .intersect(pos.board.pawn);
    for (const sq of pawns) {
        if (pos.kingAttackers(sq, victim, pos.board.occupied).isEmpty()) return true;
    }
    return false;
}

/** Pin or skewer created by the slider on `from`: a target with another piece behind it. */
function lineTactic(pos: Chess, from: number, victim: Color): "pin" | "skewer" | null {
    const piece = pos.board.get(from);
    if (!piece || !isSlider(piece.role)) return null;
    for (const front of valuableTargets(pos, from, victim)) {
        const xray = attacks(piece, from, pos.board.occupied.without(front));
        for (const back of xray.intersect(pos.board[victim])) {
            if (!between(from, back).has(front)) continue;
            const frontRole = pos.board.getRole(front)!;
            const backRole = pos.board.getRole(back)!;
            if (backRole === "pawn") continue;
            if (frontRole === "king" || PIECE_VALUE[frontRole] > PIECE_VALUE[backRole]) {
                return "skewer";
            }
            if (backRole === "king" || PIECE_VALUE[backRole] > PIECE_VALUE[frontRole]) {
                return "pin";
            }
        }
    }
    return null;
}

/**
 * The Lichess theme that best describes `uci` played from `fen`, or null if the
 * move is not a recognisable one-move tactic.
 */
export function moveTheme(fen: string, uci: string): string | null {
    const pos = positionFrom(fen);
    const move = parseUci(uci);
    if (!pos || !move || !isNormal(move) || !pos.isLegal(move)) return null;
    const mover = pos.turn;
    const victim = opposite(mover);

    const captured = capturedOn(pos, move);
    if (captured && captured.role !== "pawn" && isHanging(pos, captured.square, victim)) {
        return "hangingPiece";
    }

    const before = new Map<number, Set<number>>();
    for (const sq of pos.board[mover]) {
        if (sq !== move.from && isSlider(pos.board.getRole(sq))) {
            before.set(sq, new Set(valuableTargets(pos, sq, victim)));
        }
    }

    const after = pos.clone();
    after.play(move);

    if (isDoubleAttack(after, move.to, mover)) return "fork";

    const line = lineTactic(after, move.to, victim);
    if (line) return line;

    for (const [sq, targets] of before) {
        if (!after.board[mover].has(sq)) continue;
        for (const t of valuableTargets(after, sq, victim)) {
            if (!targets.has(t)) return "discoveredAttack";
        }
    }
    return null;
}

/** Looks for a tactic at the first move of a line, then at the attacker's next move. */
export function lineTheme(fen: string, pv: string[]): string | null {
    if (pv.length === 0) return null;
    const first = moveTheme(fen, pv[0]);
    if (first || pv.length < 3) return first;
    const pos = positionFrom(fen);
    if (!pos) return null;
    for (const uci of pv.slice(0, 2)) {
        const m = parseUci(uci);
        if (!m || !pos.isLegal(m)) return null;
        pos.play(m);
    }
    return moveTheme(makeFen(pos.toSetup()), pv[2]);
}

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
            return input.fenAfter ? lineTheme(input.fenAfter, input.replyPv) : null;
        case "missed_tactic":
            return lineTheme(input.fenBefore, input.bestPv);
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
