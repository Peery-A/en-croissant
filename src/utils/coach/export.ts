import { resolve } from "@tauri-apps/api/path";
import { exists, mkdir, writeTextFile } from "@tauri-apps/plugin-fs";
import { atomWithStorage } from "jotai/utils";
import { commands, type NormalizedGame } from "@/bindings";
import { getDatabases, query_games } from "@/utils/db";
import { getDocumentDir } from "@/utils/directories";
import type { Session } from "@/utils/session";
import { parseGamePlies } from "@/utils/trainer/games";
import { loadTrainerData, type TrainerData } from "@/utils/trainer/store";
import {
    baseName,
    buildSnapshot,
    type CoachAccountInput,
    type Site,
    snapshotMarkdown,
} from "./snapshot";

export interface CoachSettings {
    /** Player name from Accounts (sessions grouped under this name). */
    player: string;
    /** Output folder; null means <Documents>/EnCroissant/coach. */
    folder: string | null;
    /** Write the snapshot after every Trainer run. */
    autoExport: boolean;
}

export const coachSettingsAtom = atomWithStorage<CoachSettings>("coach-settings", {
    player: "",
    folder: null,
    autoExport: true,
});

export const SNAPSHOT_FILE = "coach-snapshot.json";
export const SUMMARY_FILE = "coach-summary.md";
/** Plies scanned for the opening name. */
const OPENING_PLIES = 30;
const MAX_GAMES_PER_ACCOUNT = 5000;

/** Player names shown in Accounts, as the Accounts page groups them. */
export function playerNames(sessions: Session[]): string[] {
    return Array.from(
        new Set(
            sessions
                .map((s) => s.player || s.lichess?.username || s.chessCom?.username || "")
                .filter((n) => n),
        ),
    );
}

export function accountsForPlayer(
    sessions: Session[],
    player: string,
): { site: Site; username: string }[] {
    const out: { site: Site; username: string }[] = [];
    for (const s of sessions) {
        const name = s.player || s.lichess?.username || s.chessCom?.username;
        if (name !== player) continue;
        if (s.lichess) out.push({ site: "lichess", username: s.lichess.username });
        if (s.chessCom) out.push({ site: "chesscom", username: s.chessCom.username });
    }
    return out;
}

export async function defaultCoachFolder(): Promise<string> {
    return resolve(await getDocumentDir(), "coach");
}

async function loadAllGames(db: string): Promise<NormalizedGame[]> {
    const pageSize = 500;
    const out: NormalizedGame[] = [];
    for (let page = 1; out.length < MAX_GAMES_PER_ACCOUNT; page++) {
        const res = await query_games(db, {
            options: { skipCount: true, page, pageSize, sort: "date", direction: "desc" },
        });
        out.push(...res.data);
        if (res.data.length < pageSize) break;
    }
    return out;
}

async function openingName(game: NormalizedGame): Promise<string | null> {
    const plies = parseGamePlies(game.moves, game.fen);
    const fens = plies.fens.slice(0, OPENING_PLIES + 1);
    if (!fens.length) return null;
    const res = await commands.getOpeningFromFens(fens);
    return res.status === "ok" ? res.data : null;
}

export interface ExportResult {
    folder: string;
    games: number;
    analyzedGames: number;
    missingAccounts: string[];
}

/** Collects the player's games and trainer data and writes the snapshot files. */
export async function exportCoachSnapshot(
    sessions: Session[],
    settings: CoachSettings,
    trainer?: TrainerData | null,
): Promise<ExportResult> {
    const player = settings.player.trim();
    if (!player) throw new Error("Pick your player in Trainer Settings → Claude coach export.");
    const accounts = accountsForPlayer(sessions, player);
    if (!accounts.length) throw new Error(`No accounts found under "${player}" in Accounts.`);

    const databases = (await getDatabases()).filter((d) => d.type === "success");
    const inputs: CoachAccountInput[] = [];
    const missingAccounts: string[] = [];
    for (const acc of accounts) {
        const fileName = `${acc.username}_${acc.site}.duckdb`.toLowerCase();
        const db = databases.find((d) => baseName(d.file).toLowerCase() === fileName);
        if (!db) {
            missingAccounts.push(`${acc.username} (${acc.site})`);
            continue;
        }
        const games = await loadAllGames(db.file);
        const openings: Record<number, string> = {};
        for (const g of games) {
            const name = await openingName(g).catch(() => null);
            if (name) openings[g.id] = name;
        }
        inputs.push({ ...acc, db: db.file, games, openings });
    }

    const snapshot = buildSnapshot({
        player,
        accounts: inputs,
        trainer: trainer ?? (await loadTrainerData()),
        now: Date.now(),
    });

    const folder = settings.folder || (await defaultCoachFolder());
    if (!(await exists(folder))) await mkdir(folder, { recursive: true });
    await writeTextFile(await resolve(folder, SNAPSHOT_FILE), JSON.stringify(snapshot, null, 1));
    await writeTextFile(await resolve(folder, SUMMARY_FILE), snapshotMarkdown(snapshot));
    return {
        folder,
        games: snapshot.totals.games,
        analyzedGames: snapshot.mistakes.allTime.analyzedGames,
        missingAccounts,
    };
}
