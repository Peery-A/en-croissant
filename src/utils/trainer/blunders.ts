import type { Color } from "chessops";
import type { MoveAnalysis, ScoreValue } from "@/bindings";
import { makeFen } from "chessops/fen";
import { parseUci } from "chessops";
import {
    type BlunderCategory,
    CLASSIFIER_VERSION,
    classifyBlunder,
    scoreForColor,
    winChanceFor,
} from "./classify";
import { positionFrom } from "./tactics";
import { moveLabel } from "./deviation";
import { colorOfPly, type GamePlies, timeSpentOnPly } from "./games";
import { detectBlunderTheme } from "./themes";

export interface TrainerBlunder {
    id: string;
    gameKey: string;
    ply: number;
    moveLabel: string;
    /** Position before the mistake; the player is to move. */
    fen: string;
    userColor: Color;
    playedSan: string;
    playedUci: string;
    bestSan: string;
    bestUci: string;
    /** Moves accepted as correct in a drill (best move, plus near-equal alternatives). */
    acceptUci: string[];
    bestLineSan: string[];
    /** White's point of view. */
    evalBefore: ScoreValue;
    evalAfter: ScoreValue;
    /** Drop in win chance (percentage points) caused by the move. */
    winDrop: number;
    category: BlunderCategory;
    /** Lichess puzzle theme of the specific tactic, when one was recognised. */
    theme?: string | null;
    /** Cause set by the player, overriding `category`. */
    userCategory?: BlunderCategory;
    /** Engine lines (UCI) kept so the mistake can be re-tagged when rules change. */
    bestPv?: string[];
    replyPv?: string[];
    classifierVersion?: number;
    /** Seconds spent on the move, from clock comments. */
    timeSpent: number | null;
}

const PV_KEEP = 16;

/** The cause to show and count: the player's override, else the automatic one. */
export function effectiveCategory(b: TrainerBlunder): BlunderCategory {
    return b.userCategory ?? b.category;
}

/** The puzzle theme for a mistake, ignoring the detected one when the player changed the cause. */
export function effectiveTheme(b: TrainerBlunder): string | null {
    if (b.userCategory && b.userCategory !== b.category) return null;
    return b.theme ?? null;
}

/**
 * Re-runs classification on a stored mistake with the current rules. Mistakes
 * saved before engine lines were stored are returned unchanged.
 */
export function reclassify(b: TrainerBlunder): TrainerBlunder {
    if (!b.bestPv || !b.replyPv) return b;
    const pos = positionFrom(b.fen);
    const move = parseUci(b.playedUci);
    let fenAfter: string | null = null;
    if (pos && move && pos.isLegal(move)) {
        pos.play(move);
        fenAfter = makeFen(pos.toSetup());
    }
    const category = classifyBlunder({
        fenBefore: b.fen,
        playedUci: b.playedUci,
        scoreBefore: b.evalBefore,
        scoreAfter: b.evalAfter,
        bestPv: b.bestPv,
        replyPv: b.replyPv,
    });
    return {
        ...b,
        category,
        classifierVersion: CLASSIFIER_VERSION,
        theme: detectBlunderTheme({
            category,
            fenBefore: b.fen,
            bestPv: b.bestPv,
            fenAfter,
            replyPv: b.replyPv,
            scoreBefore: b.evalBefore,
            scoreAfter: b.evalAfter,
        }),
    };
}

/** Second engine line counts as correct if it is within this many centipawns of the best. */
const ALT_MOVE_MARGIN = 50;

export interface ExtractOptions {
    gameKey: string;
    userColor: Color;
    /** Minimum drop in win chance (percentage points) to count as a mistake. */
    threshold: number;
    increment?: number;
}

export function extractBlunders(
    plies: GamePlies,
    analysis: MoveAnalysis[],
    opts: ExtractOptions,
): TrainerBlunder[] {
    const out: TrainerBlunder[] = [];
    const startTurn: Color = plies.fens[0]?.split(" ")[1] === "b" ? "black" : "white";
    for (let i = 0; i < plies.ucis.length; i++) {
        if (colorOfPly(i, startTurn) !== opts.userColor) continue;
        const before = analysis[i]?.best;
        const after = analysis[i + 1]?.best;
        if (!before?.length || !after?.length) continue;
        const best = before[0];
        if (!best.uciMoves.length || best.uciMoves[0] === plies.ucis[i]) continue;

        const scoreBefore = best.score.value;
        const scoreAfter = after[0].score.value;
        const winDrop =
            winChanceFor(scoreBefore, opts.userColor) - winChanceFor(scoreAfter, opts.userColor);
        if (winDrop < opts.threshold) continue;

        const acceptUci = [best.uciMoves[0]];
        const alt = before[1];
        if (
            alt?.uciMoves.length &&
            alt.uciMoves[0] !== plies.ucis[i] &&
            scoreForColor(best.score.value, opts.userColor) -
                scoreForColor(alt.score.value, opts.userColor) <=
                ALT_MOVE_MARGIN
        ) {
            acceptUci.push(alt.uciMoves[0]);
        }

        const category = classifyBlunder({
            fenBefore: plies.fens[i],
            playedUci: plies.ucis[i],
            scoreBefore,
            scoreAfter,
            bestPv: best.uciMoves,
            replyPv: after[0].uciMoves,
        });
        out.push({
            id: `${opts.gameKey}#${i}`,
            gameKey: opts.gameKey,
            ply: i,
            moveLabel: moveLabel(i, plies.sans[i], startTurn),
            fen: plies.fens[i],
            userColor: opts.userColor,
            playedSan: plies.sans[i],
            playedUci: plies.ucis[i],
            bestSan: best.sanMoves[0] ?? best.uciMoves[0],
            bestUci: best.uciMoves[0],
            acceptUci,
            bestLineSan: best.sanMoves.slice(0, 8),
            evalBefore: scoreBefore,
            evalAfter: scoreAfter,
            winDrop: Math.round(winDrop * 10) / 10,
            category,
            bestPv: best.uciMoves.slice(0, PV_KEEP),
            replyPv: after[0].uciMoves.slice(0, PV_KEEP),
            classifierVersion: CLASSIFIER_VERSION,
            theme: detectBlunderTheme({
                category,
                fenBefore: plies.fens[i],
                bestPv: best.uciMoves,
                fenAfter: plies.fens[i + 1] ?? null,
                replyPv: after[0].uciMoves,
                scoreBefore,
                scoreAfter,
            }),
            timeSpent: timeSpentOnPly(plies.clocks, i, opts.increment ?? 0),
        });
    }
    return out;
}
