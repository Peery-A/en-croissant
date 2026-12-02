import { describe, expect, test } from "vitest";
import type { RepertoireNode } from "../trainer/deviation";
import { indexRepertoire } from "../trainer/deviation";
import { parseGamePlies } from "../trainer/games";
import {
    aggregateOpponentReplies,
    formatLine,
    plyLabel,
    type ReplyGame,
    userScore,
} from "../trainer/openingReplies";

function game(moves: string, userColor: "white" | "black", result: string, id = 1): ReplyGame {
    const p = parseGamePlies(moves);
    return {
        sans: p.sans,
        fens: p.fens,
        userColor,
        score: userScore(result, userColor),
        date: `2026.01.${String(id).padStart(2, "0")}`,
        gameId: id,
    };
}

/** Builds a repertoire tree from move lines that share the start position. */
function repertoire(lines: string[]): RepertoireNode {
    const root: RepertoireNode = { fen: "", san: null, children: [] };
    for (const line of lines) {
        const p = parseGamePlies(line);
        root.fen = p.fens[0];
        let node = root;
        p.sans.forEach((san, i) => {
            let child = node.children.find((c) => c.san === san);
            if (!child) {
                child = { fen: p.fens[i + 1], san, children: [] };
                node.children.push(child);
            }
            node = child;
        });
    }
    return root;
}

describe("aggregateOpponentReplies", () => {
    const games = [
        game("1. e4 c5 2. Nf3 d6", "white", "1-0", 1),
        game("1. e4 c5 2. Nf3 Nc6", "white", "0-1", 2),
        game("1. e4 c5 2. Nf3 d6", "white", "1/2-1/2", 3),
        game("1. e4 e5 2. Nf3 Nc6", "white", "1-0", 4),
        game("1. d4 Nf6", "black", "0-1", 5),
    ];

    test("counts only the opponent's moves, per side, sorted by frequency", () => {
        const r = aggregateOpponentReplies(games, { maxPly: 4 });
        const white = r.filter((x) => x.userColor === "white");
        expect(white.map((x) => plyLabel(x.ply, x.reply))).toEqual([
            "1... c5",
            "2... d6",
            "1... e5",
            "2... Nc6",
            "2... Nc6",
        ]);
        const c5 = white[0];
        expect(c5.games).toBe(3);
        expect(c5.positionGames).toBe(4);
        expect([c5.wins, c5.draws, c5.losses]).toEqual([1, 1, 1]);
        const black = r.filter((x) => x.userColor === "black");
        expect(black.map((x) => x.reply)).toEqual(["d4"]);
    });

    test("respects maxPly", () => {
        const r = aggregateOpponentReplies(games, { maxPly: 2 });
        expect(r.every((x) => x.ply < 2)).toBe(true);
    });

    test("uses the most common move order as the line", () => {
        const r = aggregateOpponentReplies(games, { maxPly: 4 });
        const d6 = r.find((x) => x.reply === "d6")!;
        expect(formatLine([...d6.line, d6.reply])).toBe("1. e4 c5 2. Nf3 d6");
    });

    test("marks repertoire coverage", () => {
        const rep = indexRepertoire(repertoire(["1. e4 c5 2. Nf3 d6 3. d4", "1. e4 e5 2. Nf3"]));
        const r = aggregateOpponentReplies(games, { maxPly: 4, repertoires: { white: rep } });
        const find = (line: string) =>
            r.find((x) => x.userColor === "white" && formatLine([...x.line, x.reply]) === line)!;
        expect(find("1. e4 c5").coverage).toBe("covered");
        expect(find("1. e4 c5 2. Nf3 d6").coverage).toBe("covered");
        expect(find("1. e4 c5 2. Nf3 Nc6").coverage).toBe("gap");
        expect(find("1. e4 c5 2. Nf3 Nc6").repertoireMoves).toEqual(["d6"]);
        // The repertoire stops after 2. Nf3 in the e5 line: replies there are gaps too.
        expect(find("1. e4 e5 2. Nf3 Nc6").coverage).toBe("gap");
        expect(r.find((x) => x.userColor === "black")!.coverage).toBe("none");
    });

    test("a reply outside the repertoire tree is 'outside'", () => {
        const rep = indexRepertoire(repertoire(["1. e4 e5"]));
        const r = aggregateOpponentReplies([game("1. e4 c5 2. Nf3 d6", "white", "1-0")], {
            maxPly: 4,
            repertoires: { white: rep },
        });
        expect(r.find((x) => x.reply === "c5")!.coverage).toBe("gap");
        expect(r.find((x) => x.reply === "d6")!.coverage).toBe("outside");
    });

    test("transpositions count as covered", () => {
        // Game 1. d4 Nf6 2. Nf3 d5 reaches the repertoire's 1. d4 d5 2. Nf3 Nf6 by another order.
        const rep = indexRepertoire(repertoire(["1. d4 d5 2. Nf3 Nf6 3. e3"]));
        const r = aggregateOpponentReplies([game("1. d4 Nf6 2. Nf3 d5", "white", "1-0")], {
            maxPly: 4,
            repertoires: { white: rep },
        });
        expect(r.find((x) => x.reply === "Nf6")!.coverage).toBe("gap");
        expect(r.find((x) => x.reply === "d5")!.coverage).toBe("outside");

        // Same moves, but the position before d5 also exists in the repertoire.
        const rep2 = indexRepertoire(
            repertoire(["1. d4 d5 2. Nf3 Nf6 3. e3", "1. d4 Nf6 2. Nf3 e6"]),
        );
        const r2 = aggregateOpponentReplies([game("1. d4 Nf6 2. Nf3 d5", "white", "1-0")], {
            maxPly: 4,
            repertoires: { white: rep2 },
        });
        expect(r2.find((x) => x.reply === "d5")!.coverage).toBe("covered");
    });

    test("skips games from a non-standard start", () => {
        const g = game("1. e4 e5", "white", "1-0");
        g.fens[0] = "8/8/8/8/8/8/8/K6k w - - 0 1";
        expect(aggregateOpponentReplies([g], { maxPly: 4 })).toEqual([]);
    });
});

describe("helpers", () => {
    test("userScore", () => {
        expect(userScore("1-0", "white")).toBe(1);
        expect(userScore("1-0", "black")).toBe(0);
        expect(userScore("1/2-1/2", "black")).toBe(0.5);
        expect(userScore("*", "white")).toBeNull();
    });
    test("plyLabel", () => {
        expect(plyLabel(0, "e4")).toBe("1. e4");
        expect(plyLabel(3, "Nc6")).toBe("2... Nc6");
    });
});
