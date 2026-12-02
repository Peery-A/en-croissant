import { readDir } from "@tauri-apps/plugin-fs";
import type { Color } from "chessops";
import { commands, type NormalizedGame } from "@/bindings";
import {
    type Directory,
    type FileMetadata,
    processEntriesRecursively,
} from "@/components/files/file";
import { parsePGN } from "@/utils/chess";
import { query_games } from "@/utils/db";
import { getDocumentDir } from "@/utils/directories";
import type { LocalEngine } from "@/utils/engines";
import { unwrap } from "@/utils/unwrap";
import { extractBlunders, type TrainerBlunder } from "./blunders";
import {
    type DeviationResult,
    findDeviation,
    indexRepertoire,
    type RepertoireNode,
} from "./deviation";
import { incrementFromTimeControl, parseGamePlies } from "./games";
import { gameKey, type TrainerSettings } from "./store";

export async function fetchRecentGames(
    db: string,
    player: string,
    count: number,
): Promise<NormalizedGame[]> {
    const res = await query_games(db, {
        player1: player,
        sides: "Any",
        options: {
            skipCount: true,
            page: 1,
            pageSize: count,
            sort: "date",
            direction: "desc",
        },
    });
    return res.data;
}

/**
 * The player's games newer than the newest one already analyzed, newest first:
 * scans by date and stops at the first analyzed game, or after `limit` games.
 */
export async function fetchNewGames(
    db: string,
    player: string,
    isAnalyzed: (game: NormalizedGame) => boolean,
    limit: number,
    pageSize = 50,
): Promise<NormalizedGame[]> {
    const out: NormalizedGame[] = [];
    for (let page = 1; ; page++) {
        const res = await query_games(db, {
            player1: player,
            sides: "Any",
            options: { skipCount: true, page, pageSize, sort: "date", direction: "desc" },
        });
        for (const g of res.data) {
            if (isAnalyzed(g) || out.length >= limit) return out;
            out.push(g);
        }
        if (res.data.length < pageSize) return out;
    }
}

export function userColorIn(game: NormalizedGame, player: string): Color | null {
    const p = player.trim().toLowerCase();
    if (game.white.toLowerCase() === p) return "white";
    if (game.black.toLowerCase() === p) return "black";
    return null;
}

function flattenFiles(entries: (FileMetadata | Directory)[]): FileMetadata[] {
    return entries.flatMap((e) => (e.type === "directory" ? flattenFiles(e.children) : [e]));
}

export async function listRepertoireFiles(): Promise<FileMetadata[]> {
    const dir = await getDocumentDir();
    const entries = await processEntriesRecursively(dir, await readDir(dir));
    return flattenFiles(entries).filter((f) => f.metadata.type === "repertoire");
}

export interface LoadedRepertoire {
    path: string;
    root: RepertoireNode;
    index: Map<string, RepertoireNode>;
}

export async function loadRepertoire(path: string): Promise<LoadedRepertoire> {
    const pgn = unwrap(await commands.readGames(path, 0, 0))[0] ?? "";
    const tree = await parsePGN(pgn);
    return { path, root: tree.root, index: indexRepertoire(tree.root) };
}

export function checkDeviation(
    game: NormalizedGame,
    userColor: Color,
    repertoire: LoadedRepertoire,
): DeviationResult {
    const plies = parseGamePlies(game.moves, game.fen);
    const startTurn: Color = plies.fens[0]?.split(" ")[1] === "b" ? "black" : "white";
    return findDeviation(
        repertoire.root,
        plies.sans,
        plies.fens,
        userColor,
        startTurn,
        repertoire.index,
    );
}

export async function analyzeForBlunders({
    db,
    game,
    userColor,
    engine,
    settings,
    analysisId,
}: {
    db: string;
    game: NormalizedGame;
    userColor: Color;
    engine: LocalEngine;
    settings: TrainerSettings;
    analysisId: string;
}): Promise<TrainerBlunder[]> {
    const plies = parseGamePlies(game.moves, game.fen);
    if (plies.ucis.length === 0) return [];
    const engineSettings = (engine.settings ?? []).map((s) => ({
        ...s,
        value: s.value?.toString() ?? "",
    }));
    const analysis = unwrap(
        await commands.analyzeGame(
            analysisId,
            engine.path,
            settings.goMode,
            {
                fen: plies.fens[0],
                moves: plies.ucis,
                annotateNovelties: false,
                referenceDb: null,
                reversed: false,
            },
            engineSettings,
        ),
    );
    return extractBlunders(plies, analysis, {
        gameKey: gameKey(db, game.id),
        userColor,
        threshold: settings.threshold,
        increment: incrementFromTimeControl(game.time_control),
    });
}
