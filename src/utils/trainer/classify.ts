import { type Color, isNormal, opposite, parseUci } from "chessops";
import { makeFen } from "chessops/fen";
import type { ScoreValue } from "@/bindings";
import { getWinChance } from "@/utils/score";
import {
    attackersOf,
    capturedOn,
    forkTargets,
    fullmoveOf,
    isEndgame,
    isHanging,
    lineHasCheck,
    positionFrom,
    pvMaterialSwing,
    tacticInLine,
} from "./tactics";

/** Bump when classification rules change; stored mistakes with engine lines are re-tagged. */
export const CLASSIFIER_VERSION = 2;

export const BLUNDER_CATEGORIES = [
    "missed_mate",
    "allowed_mate",
    "hung_piece",
    "missed_threat",
    "allowed_fork",
    "allowed_tactic",
    "missed_tactic",
    "king_safety",
    "opening",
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
        description:
            "The opponent wins material with a combination (pin, skewer, discovered attack).",
    },
    missed_tactic: {
        label: "Missed a tactic",
        color: "blue",
        description: "You had a combination that won material and did not play it.",
    },
    king_safety: {
        label: "Weakened king safety",
        color: "cyan",
        description:
            "A pawn move in front of your king, or a king or rook move that gave up castling, let the opponent attack your king.",
    },
    opening: {
        label: "Opening inaccuracy",
        color: "lime",
        description:
            "A slow or inaccurate move in the first 12 moves: development, the center or move order.",
    },
    endgame: {
        label: "Endgame error",
        color: "teal",
        description: "A losing decision with few pieces left on the board.",
    },
    other: {
        label: "Positional",
        color: "gray",
        description:
            "The position got worse without a tactic: piece placement, pawn structure or a bad plan.",
    },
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

/** Plies of an engine line checked for material before stopping at a quiet move. */
const TACTIC_WINDOW = 8;

/**
 * Pawn move next to a castled king, or a king/rook move that gives up castling
 * while the king is still in the center.
 */
function weakensKing(fenBefore: string, playedUci: string): "pawn_shield" | "castling" | null {
    const pos = positionFrom(fenBefore);
    const move = parseUci(playedUci);
    if (!pos || !move || !isNormal(move)) return null;
    const me = pos.turn;
    const king = pos.board.kingOf(me);
    if (king === undefined) return null;
    const role = pos.board.getRole(move.from);
    const kingFile = king % 8;
    const kingRank = Math.floor(king / 8);
    const homeRank = me === "white" ? 0 : 7;

    if (role === "pawn") {
        const sheltered = kingFile <= 2 || kingFile >= 5;
        const kingHome = Math.abs(kingRank - homeRank) <= 1;
        const pawnRank = Math.floor(move.from / 8);
        const pawnNearKing = Math.abs((move.from % 8) - kingFile) <= 1;
        const pawnShield = Math.abs(pawnRank - homeRank) <= 2;
        return sheltered && kingHome && pawnNearKing && pawnShield ? "pawn_shield" : null;
    }

    const castlingRights = pos.castles.castlingRights.intersect(pos.board[me]);
    const kingInCenter = kingFile === 4 && kingRank === homeRank;
    if (!kingInCenter || castlingRights.isEmpty()) return null;
    const isCastle = role === "king" && pos.board.getColor(move.to) === me;
    if (role === "king" && !isCastle) return "castling";
    return role === "rook" && castlingRights.has(move.from) ? "castling" : null;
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

    // Immediate material: the opponent's best reply takes something.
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

    // Combinations: material won along the engine lines, or a recognised motif
    // (discovered attack, pin, skewer, fork) in the first few attacking moves.
    const bestSwing = pvMaterialSwing(input.fenBefore, input.bestPv, me, TACTIC_WINDOW);
    const replySwing =
        input.replyPv.length > 1 ? pvMaterialSwing(fenAfter, input.replyPv, me, TACTIC_WINDOW) : 0;
    if (bestSwing >= 2) return "missed_tactic";
    if (replySwing <= -2) return "allowed_tactic";
    if (bestSwing >= 1 && tacticInLine(input.fenBefore, input.bestPv)) return "missed_tactic";
    if (replySwing <= -1 && tacticInLine(fenAfter, input.replyPv)) return "allowed_tactic";

    // A shield pawn moved next to a castled king is the cause on its own; giving up
    // castling counts when the opponent's line goes on to check the king.
    const kingWeakening = weakensKing(input.fenBefore, input.playedUci);
    if (
        kingWeakening === "pawn_shield" ||
        (kingWeakening === "castling" && lineHasCheck(fenAfter, input.replyPv))
    ) {
        return "king_safety";
    }
    if (isEndgame(before)) return "endgame";
    if (fullmoveOf(input.fenBefore) <= 12) return "opening";
    return "other";
}
