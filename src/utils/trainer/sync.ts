import { resolve } from "@tauri-apps/api/path";
import { commands } from "@/bindings";
import { downloadChessCom } from "@/utils/chess.com/api";
import { query_games } from "@/utils/db";
import { getDatabasesDir } from "@/utils/directories";
import { downloadLichess } from "@/utils/lichess/api";
import type { Session } from "@/utils/session";
import { unwrap } from "@/utils/unwrap";

export interface LinkedAccount {
    type: "lichess" | "chesscom";
    username: string;
    token?: string;
}

/**
 * The account whose download fills this database, if any. Account databases
 * are named `<username>_lichess.duckdb` / `<username>_chesscom.duckdb`.
 */
export function accountForDatabase(dbFile: string, sessions: Session[]): LinkedAccount | null {
    const name = dbFile.split(/[\\/]/).pop() ?? "";
    const m = /^(.+)_(lichess|chesscom)\.duckdb$/.exec(name);
    if (!m) return null;
    const [, username, type] = m;
    const lower = username.toLowerCase();
    if (type === "lichess") {
        const s = sessions.find(
            (s) =>
                s.lichess?.account.username.toLowerCase() === lower ||
                s.lichess?.username.toLowerCase() === lower,
        );
        return { type: "lichess", username, token: s?.lichess?.accessToken };
    }
    return { type: "chesscom", username };
}

async function newestGame(db: string): Promise<{ count: number; timestamp: number | null }> {
    const res = await query_games(db, {
        options: { page: 1, pageSize: 1, sort: "date", direction: "desc", skipCount: false },
    });
    const g = res.data[0];
    let timestamp: number | null = null;
    if (g?.date && g.time) {
        const [y, mo, d] = g.date.split(".").map(Number);
        const [h, mi, s] = g.time.split(":").map(Number);
        timestamp = Date.UTC(y, mo - 1, d, h, mi, s);
    }
    return { count: res.count ?? 0, timestamp };
}

/**
 * Downloads games played since the newest game in `db` and appends them,
 * as the Accounts card download button does. Returns how many games were added.
 */
export async function syncAccountDatabase(db: string, account: LinkedAccount): Promise<number> {
    const before = await newestGame(db);
    const pgn = await resolve(await getDatabasesDir(), `${account.username}_${account.type}.pgn`);
    if (account.type === "lichess") {
        await downloadLichess(account.username, before.timestamp, 0, () => {}, account.token);
    } else {
        await downloadChessCom(account.username, before.timestamp);
    }
    unwrap(
        await commands.convertPgn(
            [pgn],
            db,
            before.timestamp ? before.timestamp / 1000 : null,
            `${account.username} ${account.type === "lichess" ? "Lichess" : "Chess.com"}`,
            null,
        ),
    );
    await commands.deleteEmptyGames(db);
    const after = await newestGame(db);
    return Math.max(0, after.count - before.count);
}
