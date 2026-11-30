import {
    attacks,
    Chess,
    type Color,
    isNormal,
    type Move,
    opposite,
    parseUci,
    type Role,
    type Square,
} from "chessops";
import { makeFen, parseFen } from "chessops/fen";
import type { ScoreValue } from "@/bindings";
import { getWinChance } from "@/utils/score";

export const BLUNDER_CATEGORIES = [
    "missed_mate",
    "allowed_mate",
    "hung_piece",
    "missed_threat",
    "allowed_fork",
    "allowed_tactic",
    "missed_tactic",
    "endgame",
    "other",
] as const;

export type BlunderCategory = (typeof BLUNDER_CATEGORIES)[number];

export const CATEGORY_INFO: Record<
    BlunderCategory,
    { label: string; color: string; description: string }
> = {
    missed_mate: {
        label: "Missed checkmate",
        color: "grape",
        description: "You had a forced mate and played something else.",
    },
    allowed_mate: {
        label: "Allowed checkmate",
        color: "red",
        description: "Your move let the opponent force mate.",
    },
    hung_piece: {
        label: "Hung a piece",
        color: "orange",
        description: "Your move left a piece where it could be taken for free.",
    },
    missed_threat: {
        label: "Missed opponent's threat",
        color: "yellow",
        description: "A piece was already attacked and your move did not deal with it.",
    },
    allowed_fork: {
        label: "Allowed a fork",
        color: "pink",
        description: "The opponent's reply attacks two of your pieces at once.",
    },
    allowed_tactic: {
        label: "Allowed a tactic",
        color: "violet",
        description: "The opponent wins material with a combination (pin, skewer, discovery).",
    },
    missed_tactic: {
        label: "Missed a tactic",
        color: "blue",
        description: "You had a move that won material and did not play it.",
    },
    endgame: {
        label: "Endgame error",
        color: "teal",
        description: "A losing decision with few pieces left on the board.",
    },
    other: {
        label: "Positional / other",
        color: "gray",
        description: "A large evaluation drop with no simple material cause.",
    },
};

export const PIECE_VALUE: Record<Role, number> = {
    pawn: 1,
    knight: 3,
    bishop: 3,
    rook: 5,
    queen: 9,
    king: 100,
};

/** Score from the point of view of `color`, mate scores mapped to +/-10000. */
export function scoreForColor(score: ScoreValue, color: Color): number {
    const sign = color === "white" ? 1 : -1;
    if (score.type === "mate") {
        if (score.value === 0) return -10000 * sign;
        return Math.sign(score.value) * 10000 * sign;
    }
    return score.value * sign;
}

/** Win chance (0-100) for `color`. */
export function winChanceFor(score: ScoreValue, color: Color): number {
    if (score.type === "mate") {
        return scoreForColor(score, color) > 0 ? 100 : 0;
    }
    return getWinChance(scoreForColor(score, color));
}

function isMateFor(score: ScoreValue, color: Color): boolean {
    return score.type === "mate" && scoreForColor(score, color) > 0;
}

export function positionFrom(fen: string): Chess | null {
    const setup = parseFen(fen);
    if (setup.isErr) return null;
    const pos = Chess.fromSetup(setup.value);
    return pos.isOk ? pos.value : null;
}

/** Total non-king material for one side. */
function material(pos: Chess, color: Color): number {
    let total = 0;
    for (const sq of pos.board[color]) {
        const role = pos.board.getRole(sq);
        if (role && role !== "king") total += PIECE_VALUE[role];
    }
    return total;
}

export function materialBalance(pos: Chess, color: Color): number {
    return material(pos, color) - material(pos, opposite(color));
}

/** Non-pawn, non-king material of both sides. Endgame when this is low. */
export function pieceMaterial(pos: Chess): number {
    let total = 0;
    for (const sq of pos.board.occupied) {
        const role = pos.board.getRole(sq);
        if (role && role !== "king" && role !== "pawn") total += PIECE_VALUE[role];
    }
    return total;
}

export function isEndgame(pos: Chess): boolean {
    return pieceMaterial(pos) <= 20;
}

function attackersOf(pos: Chess, square: Square, color: Color): Square[] {
    return Array.from(pos.kingAttackers(square, color, pos.board.occupied));
}

function lowestAttackerValue(pos: Chess, square: Square, color: Color): number {
    const values = attackersOf(pos, square, color).map((sq) => {
        const role = pos.board.getRole(sq);
        return role ? PIECE_VALUE[role] : 100;
    });
    return values.length ? Math.min(...values) : Number.POSITIVE_INFINITY;
}

/**
 * Whether the piece on `square` (owned by `owner`) can be won by the opponent:
 * attacked and either undefended or attacked by a cheaper piece.
 */
export function isHanging(pos: Chess, square: Square, owner: Color): boolean {
    const role = pos.board.getRole(square);
    if (!role || role === "king") return false;
    const enemy = opposite(owner);
    const cheapestAttacker = lowestAttackerValue(pos, square, enemy);
    if (!Number.isFinite(cheapestAttacker)) return false;
    const defended = attackersOf(pos, square, owner).length > 0;
    return !defended || cheapestAttacker < PIECE_VALUE[role];
}

export function capturedOn(pos: Chess, move: Move): { square: Square; role: Role } | null {
    if (!isNormal(move)) return null;
    const role = pos.board.getRole(move.to);
    if (role) return { square: move.to, role };
    const mover = pos.board.getRole(move.from);
    if (mover === "pawn" && pos.epSquare === move.to) {
        const sq = move.to + (pos.turn === "white" ? -8 : 8);
        return { square: sq, role: "pawn" };
    }
    return null;
}

/**
 * Plays a principal variation and returns the material change for `color`.
 * Plays at least `minPlies` and keeps going while the next move is a capture,
 * so recaptures are counted.
 */
export function pvMaterialSwing(
    fen: string,
    pv: string[],
    color: Color,
    minPlies = 6,
    maxPlies = 12,
): number {
    const pos = positionFrom(fen);
    if (!pos) return 0;
    const start = materialBalance(pos, color);
    for (let i = 0; i < pv.length && i < maxPlies; i++) {
        const move = parseUci(pv[i]);
        if (!move || !pos.isLegal(move)) break;
        if (i >= minPlies && !capturedOn(pos, move)) break;
        pos.play(move);
    }
    return materialBalance(pos, color) - start;
}

/** Valuable targets attacked by the piece on `from` that the owner cannot hold. */
export function forkTargets(pos: Chess, from: Square, owner: Color): Square[] {
    const piece = pos.board.get(from);
    if (!piece) return [];
    const victim = opposite(owner);
    const attacked = attacks(piece, from, pos.board.occupied).intersect(pos.board[victim]);
    const attackerValue = PIECE_VALUE[piece.role];
    const targets: Square[] = [];
    for (const sq of attacked) {
        const role = pos.board.getRole(sq);
        if (!role || role === "pawn") continue;
        if (role === "king") {
            targets.push(sq);
            continue;
        }
        const defended = attackersOf(pos, sq, victim).length > 0;
        if (!defended || PIECE_VALUE[role] > attackerValue) targets.push(sq);
    }
    return targets;
}

export interface ClassifyInput {
    /** Position before the player's move; the player is to move. */
    fenBefore: string;
    playedUci: string;
    /** Engine evaluation of fenBefore, white's point of view. */
    scoreBefore: ScoreValue;
    /** Engine evaluation after the played move, white's point of view. */
    scoreAfter: ScoreValue;
    /** Engine best line from fenBefore. */
    bestPv: string[];
    /** Engine best line for the opponent after the played move. */
    replyPv: string[];
}

export function classifyBlunder(input: ClassifyInput): BlunderCategory {
    const before = positionFrom(input.fenBefore);
    if (!before) return "other";
    const me = before.turn;
    const enemy = opposite(me);

    if (isMateFor(input.scoreBefore, me) && !isMateFor(input.scoreAfter, me)) {
        return "missed_mate";
    }
    if (isMateFor(input.scoreAfter, enemy)) {
        return "allowed_mate";
    }

    const played = parseUci(input.playedUci);
    if (!played || !before.isLegal(played)) return "other";
    const after = before.clone();
    after.play(played);
    const fenAfter = makeFen(after.toSetup());

    const reply = input.replyPv.length ? parseUci(input.replyPv[0]) : undefined;
    if (reply && after.isLegal(reply) && isNormal(reply) && isNormal(played)) {
        const captured = capturedOn(after, reply);
        if (captured && captured.role !== "pawn" && isHanging(after, captured.square, me)) {
            const wasThere =
                before.board.getRole(captured.square) === captured.role &&
                before.board.getColor(captured.square) === me &&
                captured.square !== played.to;
            const wasAttacked =
                wasThere &&
                attackersOf(before, captured.square, enemy).length > 0 &&
                isHanging(before, captured.square, me);
            return wasAttacked ? "missed_threat" : "hung_piece";
        }

        const afterReply = after.clone();
        afterReply.play(reply);
        if (forkTargets(afterReply, reply.to, enemy).length >= 2) {
            return "allowed_fork";
        }
    }

    if (pvMaterialSwing(input.fenBefore, input.bestPv, me) >= 2) {
        return "missed_tactic";
    }

    if (input.replyPv.length > 1 && pvMaterialSwing(fenAfter, input.replyPv, me) <= -2) {
        return "allowed_tactic";
    }

    if (isEndgame(before)) {
        return "endgame";
    }
    return "other";
}
