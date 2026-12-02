import { expect, test } from "vitest";
import { indexRepertoire, type RepertoireNode } from "../trainer/deviation";
import { parseGamePlies } from "../trainer/games";
import { buildOpeningTree, explorerRows } from "../trainer/openingTree";
import type { ReplyGame } from "../trainer/openingReplies";

function game(moves: string, score: number | null, id = 1): ReplyGame {
    const p = parseGamePlies(moves);
    return { sans: p.sans, fens: p.fens, userColor: "white", score, date: null, gameId: id };
}

test("tree merges transpositions and counts results per move", () => {
    const games = [
        game("1. e4 e6 2. d4 d5", 1, 1),
        game("1. d4 d5 2. e4 e6", 0, 2), // same position after move 2 by another order
        game("1. e4 c5", 0.5, 3),
    ];
    const tree = buildOpeningTree(games, "white", 10);
    const start = parseGamePlies("").fens[0];
    const rows = explorerRows(tree, start);
    expect(rows.map((r) => [r.san, r.games])).toEqual([
        ["e4", 2],
        ["d4", 1],
    ]);
    expect(rows[0]).toMatchObject({ wins: 1, draws: 1, losses: 0, coverage: "none" });
    const french = parseGamePlies("1. e4 e6 2. d4 d5").fens[4];
    expect(tree.get(french.split(" ").slice(0, 4).join(" "))?.games).toBe(2);
});

test("explorer rows mark repertoire coverage and add unplayed repertoire moves", () => {
    const p = parseGamePlies("1. e4 c5 2. Nf3");
    const node = (i: number, children: RepertoireNode[]): RepertoireNode => ({
        fen: p.fens[i],
        san: i ? p.sans[i - 1] : null,
        children,
    });
    // Repertoire: 1. e4 c5 2. Nf3, nothing against 1... e5.
    const root = node(0, [node(1, [node(2, [node(3, [])])])]);
    const index = indexRepertoire(root);
    const tree = buildOpeningTree(
        [game("1. e4 e5", 1, 1), game("1. e4 c5", 0, 2), game("1. e4 c5", 0, 3)],
        "white",
        10,
    );
    const afterE4 = explorerRows(tree, p.fens[1], index);
    expect(afterE4.map((r) => [r.san, r.coverage])).toEqual([
        ["c5", "in"],
        ["e5", "not"],
    ]);
    // After 1. e4 c5 the games stop; the repertoire move Nf3 shows with 0 games.
    const afterC5 = explorerRows(tree, p.fens[2], index);
    expect(afterC5.map((r) => [r.san, r.games, r.coverage])).toEqual([["Nf3", 0, "in"]]);
});
