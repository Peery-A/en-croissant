import { beforeEach, expect, test, vi } from "vitest";

const allGames: { id: number }[] = [];
vi.mock("@/utils/db", () => ({
    query_games: async (_db: string, q: any) => {
        const { page, pageSize } = q.options;
        return { data: allGames.slice((page - 1) * pageSize, page * pageSize), count: null };
    },
}));

import { fetchNewGames } from "../trainer/runner";
import { accountForDatabase } from "../trainer/sync";

beforeEach(() => {
    allGames.length = 0;
    // Newest first, as the date-descending query returns them.
    for (let id = 120; id >= 1; id--) allGames.push({ id });
});

test("fetchNewGames returns games newer than the newest analyzed game, across pages", async () => {
    const analyzed = new Set([57, 56, 55, 10]);
    const games = await fetchNewGames("db", "me", (g) => analyzed.has(g.id), 500, 25);
    expect(games.map((g) => g.id)).toEqual(Array.from({ length: 63 }, (_, i) => 120 - i));
});

test("fetchNewGames stops at the limit when nothing is analyzed", async () => {
    const games = await fetchNewGames("db", "me", () => false, 20, 25);
    expect(games).toHaveLength(20);
    expect(games[0].id).toBe(120);
});

test("fetchNewGames returns nothing when the newest game is analyzed", async () => {
    expect(await fetchNewGames("db", "me", (g) => g.id === 120, 500)).toEqual([]);
});

test("accountForDatabase matches account databases by file name", () => {
    const sessions = [
        {
            lichess: { username: "peery", accessToken: "tok", account: { username: "Peery" } },
            updatedAt: 0,
        },
    ] as any;
    expect(accountForDatabase("/data/db/Peery_lichess.duckdb", sessions)).toEqual({
        type: "lichess",
        username: "Peery",
        token: "tok",
    });
    expect(accountForDatabase("C:\\db\\Peery_chesscom.duckdb", sessions)).toEqual({
        type: "chesscom",
        username: "Peery",
    });
    expect(accountForDatabase("/data/db/masters.duckdb", sessions)).toBeNull();
});
