import { describe, expect, test } from "vitest";
import type { BestMoves, MoveAnalysis, ScoreValue } from "@/bindings/generated";
import { extractBlunders } from "../trainer/blunders";
import { classifyBlunder } from "../trainer/classify";
import { isHanging, pvMaterialSwing } from "../trainer/tactics";
import { findDeviation, moveLabel, type RepertoireNode } from "../trainer/deviation";
import { fenKey, incrementFromTimeControl, parseGamePlies, timeSpentOnPly } from "../trainer/games";
import { isDue, newCard, reviewCard } from "../trainer/srs";
import { detectBlunderTheme, moveTheme, recommendThemes } from "../trainer/themes";
import { Chess } from "chessops";
import { parseFen } from "chessops/fen";

const cp = (value: number): ScoreValue => ({ type: "cp", value });
const mate = (value: number): ScoreValue => ({ type: "mate", value });

describe("classifyBlunder", () => {
    test("hung piece: knight moved to a square a pawn attacks", () => {
        expect(
            classifyBlunder({
                fenBefore: "4k3/8/4p3/8/8/4N3/8/4K3 w - - 0 1",
                playedUci: "e3d5",
                scoreBefore: cp(300),
                scoreAfter: cp(0),
                bestPv: ["e1d2"],
                replyPv: ["e6d5"],
            }),
        ).toBe("hung_piece");
    });

    test("missed threat: knight already attacked, king move ignores it", () => {
        expect(
            classifyBlunder({
                fenBefore: "4k3/8/4p3/3N4/8/8/8/4K3 w - - 0 1",
                playedUci: "e1e2",
                scoreBefore: cp(300),
                scoreAfter: cp(0),
                bestPv: ["d5c7"],
                replyPv: ["e6d5"],
            }),
        ).toBe("missed_threat");
    });

    test("allowed checkmate", () => {
        expect(
            classifyBlunder({
                fenBefore: "6k1/5ppp/8/8/8/8/5PPP/r5K1 w - - 0 1",
                playedUci: "h2h3",
                scoreBefore: cp(-500),
                scoreAfter: mate(-1),
                bestPv: ["g1h2"],
                replyPv: ["a1a2"],
            }),
        ).toBe("allowed_mate");
    });

    test("missed checkmate", () => {
        expect(
            classifyBlunder({
                fenBefore: "6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1",
                playedUci: "h2h3",
                scoreBefore: mate(1),
                scoreAfter: cp(500),
                bestPv: ["a1a8"],
                replyPv: ["h7h6"],
            }),
        ).toBe("missed_mate");
    });

    test("allowed a knight fork of king and rook", () => {
        expect(
            classifyBlunder({
                fenBefore: "4k3/8/8/8/3n4/8/7P/R3K3 w - - 0 1",
                playedUci: "h2h3",
                scoreBefore: cp(0),
                scoreAfter: cp(-500),
                bestPv: ["e1d2"],
                replyPv: ["d4c2", "e1d2", "c2a1"],
            }),
        ).toBe("allowed_fork");
    });

    test("missed a tactic that wins the queen", () => {
        expect(
            classifyBlunder({
                fenBefore: "q3k3/8/8/8/8/8/7P/1R2K3 w - - 0 1",
                playedUci: "h2h3",
                scoreBefore: cp(900),
                scoreAfter: cp(0),
                bestPv: ["b1b8", "e8e7", "b8a8"],
                replyPv: ["a8a7"],
            }),
        ).toBe("missed_tactic");
    });

    test("endgame error with no material cause", () => {
        expect(
            classifyBlunder({
                fenBefore: "8/5k2/8/8/8/8/3R1K2/r7 w - - 0 1",
                playedUci: "f2e3",
                scoreBefore: cp(0),
                scoreAfter: cp(-250),
                bestPv: ["f2e3"],
                replyPv: ["a1e1"],
            }),
        ).toBe("endgame");
    });
});

describe("material helpers", () => {
    test("isHanging detects an undefended attacked piece", () => {
        const pos = Chess.fromSetup(
            parseFen("4k3/8/4p3/3N4/8/8/8/4K3 w - - 0 1").unwrap(),
        ).unwrap();
        expect(isHanging(pos, 35, "white")).toBe(true); // d5
    });

    test("pvMaterialSwing counts captures in a line", () => {
        expect(pvMaterialSwing("4k3/8/4p3/3N4/8/8/8/4K3 b - - 0 1", ["e6d5"], "black")).toBe(3);
    });
});

describe("parseGamePlies", () => {
    const movetext =
        "1. e4 {[%clk 0:29:58]} 1... e5 {[%clk 0:29:55]} 2. Nf3 {[%clk 0:29:40]} 2... Nc6 {[%clk 0:29:10]} 1-0";

    test("parses moves, positions and clocks", () => {
        const plies = parseGamePlies(movetext);
        expect(plies.sans).toEqual(["e4", "e5", "Nf3", "Nc6"]);
        expect(plies.ucis).toEqual(["e2e4", "e7e5", "g1f3", "b8c6"]);
        expect(plies.fens).toHaveLength(5);
        expect(plies.clocks).toEqual([1798, 1795, 1780, 1750]);
        expect(timeSpentOnPly(plies.clocks, 2)).toBe(18);
        expect(timeSpentOnPly(plies.clocks, 3, 5)).toBe(50);
        expect(timeSpentOnPly(plies.clocks, 0)).toBeNull();
    });

    test("parses increment from a time control", () => {
        expect(incrementFromTimeControl("1800+5")).toBe(5);
        expect(incrementFromTimeControl("1800")).toBe(0);
        expect(incrementFromTimeControl(null)).toBe(0);
    });
});

/** Builds a repertoire tree from SAN lines, as the app's TreeNode would look. */
function buildTree(lines: string[][]): RepertoireNode {
    const fenOf = (sans: string[]) => parseGamePlies(sans.join(" ")).fens.at(-1)!;
    const root: RepertoireNode = { fen: fenOf([]), san: null, children: [] };
    for (const line of lines) {
        let node = root;
        line.forEach((san, i) => {
            let child = node.children.find((c) => c.san === san);
            if (!child) {
                child = { fen: fenOf(line.slice(0, i + 1)), san, children: [] };
                node.children.push(child);
            }
            node = child;
        });
    }
    return root;
}

describe("findDeviation", () => {
    const rep = buildTree([
        ["e4", "e5", "Nf3", "Nc6", "Bb5"],
        ["e4", "c5", "Nf3", "d6", "d4"],
    ]);

    function run(sans: string[], color: "white" | "black") {
        const plies = parseGamePlies(sans.join(" "));
        return findDeviation(rep, plies.sans, plies.fens, color);
    }

    test("flags your own deviation", () => {
        const r = run(["e4", "e5", "Nf3", "Nc6", "Bc4"], "white");
        expect(r.kind).toBe("you");
        expect(r.ply).toBe(4);
        expect(r.played).toBe("Bc4");
        expect(r.expected).toEqual(["Bb5"]);
        expect(moveLabel(r.ply, r.played)).toBe("3. Bc4");
    });

    test("flags an opponent move the repertoire does not cover", () => {
        const r = run(["e4", "e6", "d4"], "white");
        expect(r.kind).toBe("opponent");
        expect(r.ply).toBe(1);
        expect(r.expected).toEqual(["e5", "c5"]);
        expect(moveLabel(r.ply, r.played)).toBe("1... e6");
    });

    test("reports end of prep when the line runs out", () => {
        const r = run(["e4", "e5", "Nf3", "Nc6", "Bb5", "a6"], "white");
        expect(r.kind).toBe("end_of_prep");
        expect(r.ply).toBe(5);
    });

    test("follows transpositions", () => {
        const rep2 = buildTree([
            ["d4", "Nf6", "Nf3", "d5", "c4"],
            ["Nf3", "Nf6", "d4"],
        ]);
        const plies = parseGamePlies("Nf3 Nf6 d4 d5 c4");
        const r = findDeviation(rep2, plies.sans, plies.fens, "white");
        expect(r.kind).toBe("in_book");
    });

    test("fenKey ignores move counters", () => {
        expect(fenKey("8/8/8/8/8/8/8/K6k w - - 5 40")).toBe("8/8/8/8/8/8/8/K6k w - -");
    });
});

describe("srs", () => {
    test("correct answers move cards up, wrong answers reset", () => {
        const now = 1_000_000;
        let card = newCard(now);
        expect(isDue(card, now)).toBe(true);
        card = reviewCard(card, true, now);
        expect(card.box).toBe(1);
        expect(isDue(card, now + 1000)).toBe(false);
        card = reviewCard(card, false, now);
        expect(card.box).toBe(0);
        expect(card.attempts).toBe(2);
        expect(card.correct).toBe(1);
    });
});

function line(score: ScoreValue, uci: string[], san: string[]): BestMoves {
    return {
        nodes: 0,
        depth: 20,
        score: { value: score, wdl: null },
        uciMoves: uci,
        sanMoves: san,
        multipv: 1,
        nps: 0,
    };
}

describe("extractBlunders", () => {
    test("finds the player's blunder and skips the opponent's moves", () => {
        // Black blunders with 2... Ke7.
        const plies = parseGamePlies("1. e4 e5 2. Qh5 Ke7 3. Qxe5+");
        const analysis: MoveAnalysis[] = [
            { best: [line(cp(30), ["e2e4"], ["e4"])], novelty: false, is_sacrifice: false },
            { best: [line(cp(30), ["e7e5"], ["e5"])], novelty: false, is_sacrifice: false },
            { best: [line(cp(0), ["d1h5"], ["Qh5"])], novelty: false, is_sacrifice: false },
            {
                best: [line(cp(0), ["b8c6"], ["Nc6"]), line(cp(-20), ["d8e7"], ["Qe7"])],
                novelty: false,
                is_sacrifice: false,
            },
            { best: [line(mate(3), ["h5e5"], ["Qxe5+"])], novelty: false, is_sacrifice: false },
        ];
        const blunders = extractBlunders(plies, analysis, {
            gameKey: "db::1",
            userColor: "black",
            threshold: 15,
        });
        expect(blunders).toHaveLength(1);
        const b = blunders[0];
        expect(b.ply).toBe(3);
        expect(b.moveLabel).toBe("2... Ke7");
        expect(b.bestSan).toBe("Nc6");
        expect(b.acceptUci).toEqual(["b8c6", "d8e7"]);
        expect(b.category).toBe("allowed_mate");
    });
});

describe("puzzle themes", () => {
    test("moveTheme recognises one-move tactics", () => {
        expect(moveTheme("4k3/8/8/8/3n4/8/7P/R3K3 b - - 0 1", "d4c2")).toBe("fork");
        expect(moveTheme("4k3/3n4/8/8/8/8/8/4KB2 w - - 0 1", "f1b5")).toBe("pin");
        expect(moveTheme("8/8/8/1q1k4/8/8/8/4K2R w - - 0 1", "h1h5")).toBe("skewer");
        // Knight jumps with check and hits the queen while the rook opens on the king.
        expect(moveTheme("4k3/1q6/8/8/4N3/8/8/4RK2 w - - 0 1", "e4d6")).toBe("discoveredAttack");
        // Uncovering a line with no second threat is not a discovered attack.
        expect(moveTheme("4k3/8/8/8/4N3/8/8/4RK2 w - - 0 1", "e4c5")).toBeNull();
        expect(moveTheme("4k3/8/8/8/8/2r5/8/1N2K3 w - - 0 1", "b1c3")).toBe("hangingPiece");
        expect(moveTheme("4k3/8/8/8/8/8/7P/4K3 w - - 0 1", "h2h3")).toBeNull();
    });

    test("detectBlunderTheme uses mate distance and the opponent's line", () => {
        const base = {
            fenBefore: "",
            bestPv: [],
            fenAfter: null,
            replyPv: [],
            scoreBefore: cp(0),
            scoreAfter: cp(0),
        };
        expect(detectBlunderTheme({ ...base, category: "missed_mate", scoreBefore: mate(2) })).toBe(
            "mateIn2",
        );
        expect(
            detectBlunderTheme({ ...base, category: "allowed_mate", scoreAfter: mate(-9) }),
        ).toBe("mateIn5");
        expect(
            detectBlunderTheme({
                ...base,
                category: "allowed_tactic",
                fenAfter: "8/8/8/1q1k4/8/8/8/4K2R w - - 0 1",
                replyPv: ["h1h5", "d5e4", "h5b5"],
            }),
        ).toBe("skewer");
    });

    test("recommendThemes ranks themes by mistakes and respects the database's themes", () => {
        const recs = recommendThemes(
            [
                { category: "allowed_fork", theme: "fork" },
                { category: "hung_piece", theme: "hangingPiece" },
                { category: "allowed_fork", theme: "fork" },
                { category: "allowed_tactic", theme: null },
            ],
            ["fork", "hangingPiece", "pin", "discoveredAttack"],
        );
        expect(recs[0]).toEqual({ theme: "fork", weight: 2, categories: ["allowed_fork"] });
        expect(recs.find((r) => r.theme === "pin")?.weight).toBe(0.5);
        expect(recs.find((r) => r.theme === "skewer")).toBeUndefined();
    });
});

test("moveTheme counts a piece plus an undefended pawn as a fork", () => {
    // Blackburne Shilling trap: 4... Qg5 hits the e5 knight and the g2 pawn.
    const plies = parseGamePlies("1. e4 e5 2. Nf3 Nc6 3. Bc4 Nd4 4. Nxe5");
    expect(moveTheme(plies.fens.at(-1)!, "d8g5")).toBe("fork");
});

describe("classifyBlunder: new causes", () => {
    test("weakened king safety: pawn move in front of the king lets the queen check", () => {
        expect(
            classifyBlunder({
                fenBefore: "6k1/5ppp/8/8/8/1q6/5PPP/6K1 w - - 0 30",
                playedUci: "f2f3",
                scoreBefore: cp(-100),
                scoreAfter: cp(-350),
                bestPv: ["g1f1"],
                replyPv: ["b3e3", "g1h1", "e3e1"],
            }),
        ).toBe("king_safety");
    });

    test("opening inaccuracy: quiet early move with no tactic", () => {
        // 1. e4 e5 2. Qh5 Nc6 3. ? White plays a slow move; no material in either line.
        expect(
            classifyBlunder({
                fenBefore: "r1bqkbnr/pppp1ppp/2n5/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR w KQkq - 2 3",
                playedUci: "h5d1",
                scoreBefore: cp(0),
                scoreAfter: cp(-150),
                bestPv: ["f1c4", "g7g6", "h5f3"],
                replyPv: ["g8f6", "g1f3", "f8c5"],
            }),
        ).toBe("opening");
    });

    test("missed tactic: a discovered attack that wins a pawn is still a tactic", () => {
        // White's Nd6+ discovers the rook on e8 and hits b7; the engine line nets a pawn.
        expect(
            classifyBlunder({
                fenBefore: "4k3/1p6/8/8/4N3/8/8/4RK2 w - - 0 40",
                playedUci: "f1f2",
                scoreBefore: cp(500),
                scoreAfter: cp(250),
                bestPv: ["e4d6", "e8d7", "d6b7"],
                replyPv: ["e8d7"],
            }),
        ).toBe("missed_tactic");
    });
});

describe("reclassify and overrides", () => {
    test("reclassify uses stored engine lines; override wins for display and themes", async () => {
        const { reclassify, effectiveCategory, effectiveTheme } =
            await import("../trainer/blunders");
        const base = {
            id: "x",
            gameKey: "g",
            ply: 4,
            moveLabel: "3. Qd1",
            fen: "r1bqkbnr/pppp1ppp/2n5/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR w KQkq - 2 3",
            userColor: "white" as const,
            playedSan: "Qd1",
            playedUci: "h5d1",
            bestSan: "Bc4",
            bestUci: "f1c4",
            acceptUci: ["f1c4"],
            bestLineSan: [],
            evalBefore: cp(0),
            evalAfter: cp(-150),
            winDrop: 15,
            category: "other" as const,
            timeSpent: null,
            bestPv: ["f1c4", "g7g6", "h5f3"],
            replyPv: ["g8f6", "g1f3", "f8c5"],
            classifierVersion: 1,
        };
        const updated = reclassify(base);
        expect(updated.category).toBe("opening");
        expect(updated.classifierVersion).toBe(2);
        const overridden = { ...updated, theme: "fork", userCategory: "missed_tactic" as const };
        expect(effectiveCategory(overridden)).toBe("missed_tactic");
        expect(effectiveTheme(overridden)).toBeNull();
        const { bestPv: _b, replyPv: _r, ...noLines } = base;
        expect(reclassify(noLines)).toBe(noLines);
    });
});

test("king safety: g4 in front of the castled king", () => {
    const plies = parseGamePlies("1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. O-O Nf6 5. d3 d6 6. h3 O-O");
    expect(
        classifyBlunder({
            fenBefore: plies.fens.at(-1)!,
            playedUci: "g2g4",
            scoreBefore: cp(30),
            scoreAfter: cp(-120),
            bestPv: ["c2c3", "a7a6"],
            replyPv: ["f6g4", "h3g4", "c8g4"],
        }),
    ).toBe("king_safety");
});

describe("drill queue", () => {
    const mk = (id: string, category: any, userColor: "white" | "black", winDrop: number) =>
        ({ id, category, userColor, winDrop }) as any;
    const blunders = [
        mk("a", "hung_piece", "white", 20),
        mk("b", "hung_piece", "black", 40),
        mk("c", "missed_tactic", "white", 30),
        { ...mk("d", "other", "white", 50), userCategory: "hung_piece" },
    ];

    test("filters by effective cause and side, due first, biggest first", async () => {
        const { buildDrillQueue, dueCounts } = await import("../trainer/drillQueue");
        const now = 1000;
        const cards = { a: { box: 2, due: 5000, attempts: 1, correct: 1, lastReviewed: 0 } };
        expect(
            buildDrillQueue(
                blunders,
                cards,
                { category: "hung_piece", side: "all", includeNotDue: false },
                now,
            ),
        ).toEqual(["d", "b"]);
        expect(
            buildDrillQueue(
                blunders,
                cards,
                { category: "hung_piece", side: "white", includeNotDue: true },
                now,
            ),
        ).toEqual(["d", "a"]);
        const counts = dueCounts(blunders, cards, "all", now);
        expect(counts).toMatchObject({ total: 4, due: 3 });
        expect(counts.byCategory.hung_piece).toEqual({ total: 3, due: 2 });
    });
});
