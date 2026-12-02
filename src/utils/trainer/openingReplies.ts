import type { Color } from "chessops";
import { INITIAL_FEN } from "chessops/fen";
import type { RepertoireNode } from "./deviation";
import { fenKey } from "./games";

export interface ReplyGame {
    sans: string[];
    /** Positions before each ply plus the final one (length = sans + 1). */
    fens: string[];
    userColor: Color;
    /** Points for the user: 1 win, 0.5 draw, 0 loss, null unknown. */
    score: number | null;
    date: string | null;
    gameId: number;
}

/**
 * How a reply relates to the user's repertoire:
 * - covered: the repertoire has this reply (or a transposition to its position)
 * - gap: the repertoire reaches this position but not this reply
 * - outside: the game had already left the repertoire before this position
 * - none: no repertoire for this side
 */
export type ReplyCoverage = "covered" | "gap" | "outside" | "none";

export interface OpponentReply {
    /** fenKey of the position before the reply, plus the reply. */
    id: string;
    userColor: Color;
    /** Ply index of the reply (0 = White's first move). */
    ply: number;
    /** Most common move order that reached the position, then the reply. */
    line: string[];
    reply: string;
    /** Games that reached the position. */
    positionGames: number;
    /** Games where the opponent played this reply. */
    games: number;
    wins: number;
    draws: number;
    losses: number;
    coverage: ReplyCoverage;
    /** Repertoire moves at the position, for gaps. */
    repertoireMoves: string[];
    lastDate: string | null;
    lastGameId: number;
}

interface PositionAcc {
    key: string;
    ply: number;
    userColor: Color;
    total: number;
    paths: Map<string, number>;
    replies: Map<
        string,
        Omit<OpponentReply, "line" | "positionGames" | "coverage" | "repertoireMoves"> & {
            afterKey: string;
        }
    >;
}

const START_KEY = fenKey(INITIAL_FEN);

/**
 * Aggregates the opponent's choices across the user's games. Only positions
 * where the opponent is to move, within the first `maxPly` plies, are counted.
 * Positions are matched by FEN, so transpositions count together.
 */
export function aggregateOpponentReplies(
    games: ReplyGame[],
    {
        maxPly,
        repertoires = {},
    }: {
        maxPly: number;
        repertoires?: Partial<Record<Color, Map<string, RepertoireNode>>>;
    },
): OpponentReply[] {
    const positions = new Map<string, PositionAcc>();

    for (const g of games) {
        if (g.fens.length === 0 || fenKey(g.fens[0]) !== START_KEY) continue;
        const limit = Math.min(maxPly, g.sans.length);
        for (let i = 0; i < limit; i++) {
            const mover: Color = i % 2 === 0 ? "white" : "black";
            if (mover === g.userColor) continue;
            const key = `${g.userColor}|${fenKey(g.fens[i])}`;
            let acc = positions.get(key);
            if (!acc) {
                acc = {
                    key,
                    ply: i,
                    userColor: g.userColor,
                    total: 0,
                    paths: new Map(),
                    replies: new Map(),
                };
                positions.set(key, acc);
            }
            acc.total++;
            const path = g.sans.slice(0, i).join(" ");
            acc.paths.set(path, (acc.paths.get(path) ?? 0) + 1);

            const san = g.sans[i];
            let r = acc.replies.get(san);
            if (!r) {
                r = {
                    id: `${key}|${san}`,
                    userColor: g.userColor,
                    ply: i,
                    reply: san,
                    games: 0,
                    wins: 0,
                    draws: 0,
                    losses: 0,
                    lastDate: null,
                    lastGameId: g.gameId,
                    afterKey: fenKey(g.fens[i + 1]),
                };
                acc.replies.set(san, r);
            }
            r.games++;
            if (g.score === 1) r.wins++;
            else if (g.score === 0.5) r.draws++;
            else if (g.score === 0) r.losses++;
            if (!r.lastDate || (g.date && g.date > r.lastDate)) {
                r.lastDate = g.date;
                r.lastGameId = g.gameId;
            }
        }
    }

    const out: OpponentReply[] = [];
    for (const acc of positions.values()) {
        const line = mostCommon(acc.paths).split(" ").filter(Boolean);
        const index = repertoires[acc.userColor];
        const fen = acc.key.slice(acc.key.indexOf("|") + 1);
        const node = index?.get(fen);
        const repertoireMoves = (node?.children ?? [])
            .map((c) => c.san)
            .filter((s): s is string => !!s);
        for (const { afterKey, ...r } of acc.replies.values()) {
            let coverage: ReplyCoverage = "none";
            if (index) {
                if (!node) coverage = "outside";
                // A different move order into a repertoire position also counts.
                else if (repertoireMoves.includes(r.reply) || index.has(afterKey))
                    coverage = "covered";
                else coverage = "gap";
            }
            out.push({
                ...r,
                line,
                positionGames: acc.total,
                coverage,
                repertoireMoves: coverage === "gap" ? repertoireMoves : [],
            });
        }
    }

    return out.sort((a, b) => b.games - a.games || a.ply - b.ply || a.reply.localeCompare(b.reply));
}

function mostCommon(counts: Map<string, number>): string {
    let best = "";
    let bestCount = -1;
    for (const [k, v] of counts) {
        if (v > bestCount) {
            best = k;
            bestCount = v;
        }
    }
    return best;
}

/** Points for the user from a PGN result. */
export function userScore(result: string, userColor: Color): number | null {
    if (result === "1/2-1/2") return 0.5;
    if (result === "1-0") return userColor === "white" ? 1 : 0;
    if (result === "0-1") return userColor === "black" ? 1 : 0;
    return null;
}

/** "1. e4 c5 2. Nf3" from a move list starting at White's first move. */
export function formatLine(sans: string[]): string {
    return sans.map((san, i) => (i % 2 === 0 ? `${i / 2 + 1}. ${san}` : san)).join(" ");
}

/** "2... Nc6" or "3. Bb5" for the move at `ply`. */
export function plyLabel(ply: number, san: string): string {
    const num = Math.floor(ply / 2) + 1;
    return `${num}${ply % 2 === 0 ? "." : "..."} ${san}`;
}
