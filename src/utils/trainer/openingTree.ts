import type { Color } from "chessops";
import { INITIAL_FEN } from "chessops/fen";
import type { RepertoireNode } from "./deviation";
import { fenKey } from "./games";
import type { ReplyGame } from "./openingReplies";

export interface ExplorerMove {
    san: string;
    games: number;
    wins: number;
    draws: number;
    losses: number;
    /** fenKey of the position after the move. */
    afterKey: string;
    lastDate: string | null;
    lastGameId: number | null;
}

export interface ExplorerPosition {
    games: number;
    moves: Map<string, ExplorerMove>;
}

/** The user's games of one color as a position tree, keyed by fenKey (transpositions merge). */
export type OpeningTree = Map<string, ExplorerPosition>;

export function buildOpeningTree(games: ReplyGame[], color: Color, maxPly: number): OpeningTree {
    const tree: OpeningTree = new Map();
    const start = fenKey(INITIAL_FEN);
    for (const g of games) {
        if (g.userColor !== color || g.fens.length === 0 || fenKey(g.fens[0]) !== start) continue;
        const limit = Math.min(maxPly, g.sans.length);
        for (let i = 0; i <= limit; i++) {
            const key = fenKey(g.fens[i]);
            let pos = tree.get(key);
            if (!pos) {
                pos = { games: 0, moves: new Map() };
                tree.set(key, pos);
            }
            pos.games++;
            if (i === limit) break;
            const san = g.sans[i];
            let m = pos.moves.get(san);
            if (!m) {
                m = {
                    san,
                    games: 0,
                    wins: 0,
                    draws: 0,
                    losses: 0,
                    afterKey: fenKey(g.fens[i + 1]),
                    lastDate: null,
                    lastGameId: null,
                };
                pos.moves.set(san, m);
            }
            m.games++;
            if (g.score === 1) m.wins++;
            else if (g.score === 0.5) m.draws++;
            else if (g.score === 0) m.losses++;
            if (m.lastDate === null || (g.date && g.date > m.lastDate)) {
                m.lastDate = g.date;
                m.lastGameId = g.gameId;
            }
        }
    }
    return tree;
}

/**
 * How a move relates to the repertoire at this position:
 * - in: the repertoire has the move (or reaches the same position another way)
 * - not: the repertoire has this position but not this move
 * - outside: the repertoire does not reach this position
 * - none: no repertoire for this color
 */
export type MoveCoverage = "in" | "not" | "outside" | "none";

export interface ExplorerRow extends ExplorerMove {
    coverage: MoveCoverage;
}

/**
 * Moves from the position, most played first. Repertoire moves never played
 * from here are appended with 0 games.
 */
export function explorerRows(
    tree: OpeningTree,
    fen: string,
    repertoire?: Map<string, RepertoireNode>,
): ExplorerRow[] {
    const key = fenKey(fen);
    const pos = tree.get(key);
    const node = repertoire?.get(key);
    const repMoves = (node?.children ?? []).map((c) => c.san).filter((s): s is string => !!s);
    const coverage = (m: ExplorerMove): MoveCoverage => {
        if (!repertoire) return "none";
        if (!node) return "outside";
        return repMoves.includes(m.san) || repertoire.has(m.afterKey) ? "in" : "not";
    };
    const rows: ExplorerRow[] = Array.from(pos?.moves.values() ?? [])
        .map((m) => ({ ...m, coverage: coverage(m) }))
        .sort((a, b) => b.games - a.games || a.san.localeCompare(b.san));
    for (const san of repMoves) {
        if (rows.some((r) => r.san === san)) continue;
        rows.push({
            san,
            games: 0,
            wins: 0,
            draws: 0,
            losses: 0,
            afterKey: "",
            lastDate: null,
            lastGameId: null,
            coverage: "in",
        });
    }
    return rows;
}
