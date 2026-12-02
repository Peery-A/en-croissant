import { describe, expect, test } from "vitest";
import type { NormalizedGame } from "@/bindings";
import { accountsForPlayer, playerNames } from "../coach/export";
import {
    buildSnapshot,
    openingFamily,
    parseGameDate,
    snapshotMarkdown,
    speedClass,
} from "../coach/snapshot";
import type { TrainerBlunder } from "../trainer/blunders";
import type { TrainerData } from "../trainer/store";

const NOW = Date.UTC(2026, 11, 2, 12);
const DAY = 24 * 60 * 60 * 1000;

function dateStr(daysAgo: number): string {
    const d = new Date(NOW - daysAgo * DAY);
    return `${d.getUTCFullYear()}.${String(d.getUTCMonth() + 1).padStart(2, "0")}.${String(d.getUTCDate()).padStart(2, "0")}`;
}

function game(
    id: number,
    daysAgo: number,
    white: string,
    black: string,
    result: NormalizedGame["result"],
    elo = 1200,
): NormalizedGame {
    return {
        id,
        fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
        event: "Rated game",
        site: `https://lichess.org/g${id}`,
        date: dateStr(daysAgo),
        time: "12:00:00",
        white,
        black,
        white_elo: white === "alec" ? elo : 1250,
        black_elo: black === "alec" ? elo : 1250,
        result,
        ply_count: 60,
        moves: "1. e4 e5",
        time_control: "1800+0",
    };
}

function blunder(
    gameKey: string,
    ply: number,
    category: TrainerBlunder["category"],
): TrainerBlunder {
    return {
        id: `${gameKey}#${ply}`,
        gameKey,
        ply,
        moveLabel: `${Math.floor(ply / 2) + 1}. Nf3`,
        fen: "8/8/8/8/8/8/8/8 w - - 0 1",
        userColor: "white",
        playedSan: "Nf3",
        playedUci: "g1f3",
        bestSan: "d4",
        bestUci: "d2d4",
        acceptUci: ["d2d4"],
        bestLineSan: ["d4", "d5"],
        evalBefore: { type: "cp", value: 50 },
        evalAfter: { type: "cp", value: -300 },
        winDrop: 30,
        category,
        timeSpent: 10,
    };
}

const DB = "/data/db/alec_lichess.duckdb";
const games = [
    game(1, 5, "alec", "bob", "1-0", 1220),
    game(2, 10, "carl", "alec", "1-0", 1210),
    game(3, 40, "alec", "dan", "1/2-1/2", 1180),
    game(4, 100, "erin", "alec", "0-1", 1150),
    // A friend's game in the same database must be ignored.
    game(5, 3, "bob", "carl", "1-0"),
];

const trainer: TrainerData = {
    version: 1,
    cards: {
        [`alec_lichess.duckdb::1#20`]: {
            box: 3,
            due: NOW + DAY,
            attempts: 3,
            correct: 3,
            lastReviewed: NOW - DAY,
        },
    },
    games: {
        "alec_lichess.duckdb::1": {
            key: "alec_lichess.duckdb::1",
            db: DB,
            game: games[0],
            userColor: "white",
            analyzedAt: NOW,
            blunders: [
                blunder("alec_lichess.duckdb::1", 20, "hung_piece"),
                blunder("alec_lichess.duckdb::1", 40, "missed_tactic"),
            ],
            deviation: { kind: "you", ply: 4, fen: "x", played: "Bc4", expected: ["Nf3"] },
            repertoireFile: null,
        },
        "alec_lichess.duckdb::3": {
            key: "alec_lichess.duckdb::3",
            db: DB,
            game: games[2],
            userColor: "white",
            analyzedAt: NOW,
            blunders: [blunder("alec_lichess.duckdb::3", 10, "hung_piece")],
            deviation: { kind: "you", ply: 4, fen: "x", played: "Bc4", expected: ["Nf3"] },
            repertoireFile: null,
        },
        // Friend's database: excluded.
        "bob_lichess.duckdb::9": {
            key: "bob_lichess.duckdb::9",
            db: "/data/db/bob_lichess.duckdb",
            game: game(9, 2, "bob", "carl", "1-0"),
            userColor: "white",
            analyzedAt: NOW,
            blunders: [blunder("bob_lichess.duckdb::9", 10, "other")],
            deviation: null,
            repertoireFile: null,
        },
    },
};

const snapshot = buildSnapshot({
    player: "Alec",
    accounts: [
        {
            site: "lichess",
            username: "Alec",
            db: DB,
            games,
            openings: {
                1: "Italian Game: Two Knights Defense",
                3: "Italian Game",
                2: "Sicilian Defense",
            },
        },
    ],
    trainer,
    now: NOW,
});

describe("coach snapshot", () => {
    test("counts only the player's games", () => {
        expect(snapshot.totals.allTime).toMatchObject({ games: 4, wins: 2, draws: 1, losses: 1 });
        expect(snapshot.totals.last30Days).toMatchObject({ games: 2, wins: 1, losses: 1 });
        expect(snapshot.totals.previous30Days).toMatchObject({ games: 1, draws: 1 });
        expect(snapshot.recentGames.map((g) => g.opponent)).toEqual(["bob", "carl", "dan", "erin"]);
    });

    test("rating trend per speed", () => {
        expect(snapshot.ratings).toHaveLength(1);
        expect(snapshot.ratings[0]).toMatchObject({
            speed: "classical",
            current: 1220,
            days30Ago: 1180,
            days90Ago: 1150,
            peak: 1220,
        });
    });

    test("mistakes exclude friends and split by period", () => {
        expect(snapshot.mistakes.allTime).toMatchObject({
            analyzedGames: 2,
            mistakes: 3,
            mistakesPerGame: 1.5,
        });
        expect(snapshot.mistakes.last30Days).toMatchObject({ analyzedGames: 1, mistakes: 2 });
        expect(snapshot.mistakes.previous30Days).toMatchObject({ analyzedGames: 1, mistakes: 1 });
        expect(snapshot.mistakes.allTime.byCause[0]).toMatchObject({
            cause: "hung_piece",
            count: 2,
        });
        expect(snapshot.recentMistakes).toHaveLength(3);
        expect(snapshot.recentMistakes[0]).toMatchObject({ opponent: "bob", drill: { box: 3 } });
    });

    test("openings, drills and repertoire", () => {
        expect(snapshot.openings.white[0]).toMatchObject({
            family: "Italian Game",
            analyzedGames: 2,
            mistakesPerGame: 1.5,
        });
        expect(snapshot.openings.white[0].allTime).toMatchObject({ games: 2 });
        expect(snapshot.drills).toMatchObject({
            mistakes: 3,
            drilled: 1,
            learned: 1,
            accuracyPct: 100,
        });
        expect(snapshot.repertoire.counts.you).toBe(2);
        expect(snapshot.repertoire.youLeftRepertoire[0]).toMatchObject({ count: 2, played: "Bc4" });
    });

    test("markdown summary renders", () => {
        const md = snapshotMarkdown(snapshot);
        expect(md).toContain("# Coach snapshot: Alec");
        expect(md).toContain("Hung a piece");
        expect(md).toContain("Italian Game");
    });
});

describe("helpers", () => {
    test("speedClass", () => {
        expect(speedClass("60+0")).toBe("bullet");
        expect(speedClass("180+2")).toBe("blitz");
        expect(speedClass("600+0")).toBe("rapid");
        expect(speedClass("1800")).toBe("classical");
        expect(speedClass("1/86400")).toBe("daily");
        expect(speedClass(null)).toBe("unknown");
    });

    test("parseGameDate and openingFamily", () => {
        expect(parseGameDate("2026.11.30", "10:00:00")).toBe(Date.UTC(2026, 10, 30, 10));
        expect(parseGameDate("????.??.??")).toBeNull();
        expect(openingFamily("Sicilian Defense: Najdorf")).toBe("Sicilian Defense");
        expect(openingFamily(null)).toBe("Unknown");
    });

    test("accounts grouped under a player", () => {
        const sessions = [
            { player: "Alec", lichess: { username: "alec_l", account: {} as never }, updatedAt: 0 },
            { player: "Alec", chessCom: { username: "alec_c", stats: {} as never }, updatedAt: 0 },
            { player: "Bob", lichess: { username: "bob", account: {} as never }, updatedAt: 0 },
        ];
        expect(playerNames(sessions)).toEqual(["Alec", "Bob"]);
        expect(accountsForPlayer(sessions, "Alec")).toEqual([
            { site: "lichess", username: "alec_l" },
            { site: "chesscom", username: "alec_c" },
        ]);
    });
});
