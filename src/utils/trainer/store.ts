import { appDataDir, resolve } from "@tauri-apps/api/path";
import { exists, readTextFile, writeTextFile } from "@tauri-apps/plugin-fs";
import type { Color } from "chessops";
import { atom } from "jotai";
import { atomWithStorage, createJSONStorage } from "jotai/utils";
import type { GoMode, NormalizedGame } from "@/bindings";
import { reclassify, type TrainerBlunder } from "./blunders";
import { CLASSIFIER_VERSION } from "./classify";
import type { DeviationResult } from "./deviation";
import type { Card } from "./srs";

export interface TrainerGame {
    key: string;
    db: string;
    game: NormalizedGame;
    userColor: Color;
    /** Epoch ms of the engine pass, or null if only the repertoire check ran. */
    analyzedAt: number | null;
    blunders: TrainerBlunder[] | null;
    deviation: DeviationResult | null;
    repertoireFile: string | null;
}

export interface TrainerData {
    version: 1;
    games: Record<string, TrainerGame>;
    cards: Record<string, Card>;
}

export const emptyTrainerData = (): TrainerData => ({ version: 1, games: {}, cards: {} });

export const trainerDataAtom = atom<TrainerData | null>(null);

export interface TrainerSettings {
    database: string | null;
    player: string;
    /**
     * "new": games since the last analyzed one; "recent": the `gameCount` most
     * recent, skipping analyzed ones; "reanalyze": the `gameCount` most recent, all.
     */
    scope?: "new" | "recent" | "reanalyze";
    /** Download new games from the linked Lichess/Chess.com account before analyzing. */
    syncFirst?: boolean;
    gameCount: number;
    engine: string;
    goMode: Exclude<GoMode, { t: "Infinite" } | { t: "PlayersTime" }>;
    threshold: number;
    whiteRepertoire: string | null;
    blackRepertoire: string | null;
}

export const trainerSettingsAtom = atomWithStorage<TrainerSettings>("trainer-settings", {
    database: null,
    player: "",
    scope: "new",
    syncFirst: true,
    gameCount: 20,
    engine: "",
    goMode: { t: "Time", c: 300 },
    threshold: 15,
    whiteRepertoire: null,
    blackRepertoire: null,
});

export function gameKey(db: string, gameId: number): string {
    return `${db}::${gameId}`;
}

async function trainerFile(): Promise<string> {
    return resolve(await appDataDir(), "trainer.json");
}

/** Re-tags stored mistakes whose classification predates the current rules. */
export function migrateTrainerData(data: TrainerData): { data: TrainerData; changed: boolean } {
    let changed = false;
    const games: Record<string, TrainerGame> = {};
    for (const [key, g] of Object.entries(data.games)) {
        if (
            !g.blunders?.some((b) => (b.classifierVersion ?? 1) < CLASSIFIER_VERSION && b.replyPv)
        ) {
            games[key] = g;
            continue;
        }
        changed = true;
        games[key] = {
            ...g,
            blunders: g.blunders.map((b) =>
                (b.classifierVersion ?? 1) < CLASSIFIER_VERSION ? reclassify(b) : b,
            ),
        };
    }
    return { data: changed ? { ...data, games } : data, changed };
}

/** Mistakes analyzed before engine lines were stored; re-analysis re-tags them. */
export function countOutdated(data: TrainerData | null): number {
    if (!data) return 0;
    return Object.values(data.games)
        .flatMap((g) => g.blunders ?? [])
        .filter((b) => !b.replyPv).length;
}

export async function loadTrainerData(): Promise<TrainerData> {
    const file = await trainerFile();
    if (!(await exists(file))) return emptyTrainerData();
    try {
        const data = JSON.parse(await readTextFile(file)) as TrainerData;
        if (data?.version !== 1 || typeof data.games !== "object") return emptyTrainerData();
        data.cards ??= {};
        const migrated = migrateTrainerData(data);
        if (migrated.changed) await saveTrainerData(migrated.data);
        return migrated.data;
    } catch {
        return emptyTrainerData();
    }
}

export async function saveTrainerData(data: TrainerData): Promise<void> {
    await writeTextFile(await trainerFile(), JSON.stringify(data));
}

export function allBlunders(data: TrainerData | null): TrainerBlunder[] {
    if (!data) return [];
    return Object.values(data.games)
        .flatMap((g) => g.blunders ?? [])
        .sort((a, b) => b.id.localeCompare(a.id));
}

/** Category filter shared between the Mistakes and Drill tabs ("all" for every category). */
export const drillCategoryAtom = atom<string>("all");

/** Trainer page sub-tab, kept for the session so returning from the board restores it. */
export const trainerViewAtom = atomWithStorage<string>(
    "trainer-view",
    "mistakes",
    createJSONStorage<string>(() => sessionStorage),
);

/** Side filter shared by the Mistakes, Drill and Repertoire views. */
export const trainerSideAtom = atomWithStorage<"all" | "white" | "black">(
    "trainer-side",
    "all",
    createJSONStorage<"all" | "white" | "black">(() => sessionStorage),
);
