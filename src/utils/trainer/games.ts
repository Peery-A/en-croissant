import { type Color, makeUci } from "chessops";
import { makeFen } from "chessops/fen";
import { defaultGame, parseComment, parsePgn, startingPosition } from "chessops/pgn";
import { parseSan } from "chessops/san";

export interface GamePlies {
    /** FEN before each ply, plus the final position (length = plies + 1). */
    fens: string[];
    sans: string[];
    ucis: string[];
    /** Clock remaining (seconds) for the player who made each ply, if recorded. */
    clocks: (number | null)[];
}

/**
 * Parses the mainline of a game. `movetext` may be a full PGN or bare movetext
 * (as stored in En Croissant databases). `initialFen` overrides the start position.
 */
export function parseGamePlies(movetext: string, initialFen?: string | null): GamePlies {
    const result: GamePlies = { fens: [], sans: [], ucis: [], clocks: [] };
    const game = parsePgn(movetext)[0] ?? defaultGame();
    if (initialFen && !game.headers.has("FEN")) {
        game.headers.set("FEN", initialFen);
    }
    const start = startingPosition(game.headers);
    if (start.isErr) return result;
    const pos = start.value;
    result.fens.push(makeFen(pos.toSetup()));
    for (const node of game.moves.mainline()) {
        const move = parseSan(pos, node.san);
        if (!move) break;
        result.sans.push(node.san);
        result.ucis.push(makeUci(move));
        let clock: number | null = null;
        for (const c of node.comments ?? []) {
            const parsed = parseComment(c);
            if (parsed.clock !== undefined) clock = parsed.clock;
        }
        result.clocks.push(clock);
        pos.play(move);
        result.fens.push(makeFen(pos.toSetup()));
    }
    return result;
}

/** Seconds spent on ply `i`, from the player's previous clock reading. */
export function timeSpentOnPly(clocks: (number | null)[], i: number, increment = 0): number | null {
    const now = clocks[i];
    const prev = i >= 2 ? clocks[i - 2] : null;
    if (now == null || prev == null) return null;
    return Math.max(0, prev - now + increment);
}

/** Increment in seconds from a PGN TimeControl tag such as "1800+5". */
export function incrementFromTimeControl(tc?: string | null): number {
    if (!tc) return 0;
    const m = /\+(\d+(?:\.\d+)?)/.exec(tc);
    return m ? Number(m[1]) : 0;
}

export function colorOfPly(i: number, startTurn: Color): Color {
    const even = i % 2 === 0;
    if (startTurn === "white") return even ? "white" : "black";
    return even ? "black" : "white";
}

/** FEN without the halfmove and fullmove counters, for position matching. */
export function fenKey(fen: string): string {
    return fen.split(" ").slice(0, 4).join(" ");
}
