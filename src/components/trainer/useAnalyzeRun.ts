import { notifications } from "@mantine/notifications";
import { useAtomValue } from "jotai";
import { useMemo, useRef, useState } from "react";
import { commands } from "@/bindings";
import { enginesAtom, sessionsAtom } from "@/state/atoms";
import type { LocalEngine } from "@/utils/engines";
import type { TrainerBlunder } from "@/utils/trainer/blunders";
import type { DeviationResult } from "@/utils/trainer/deviation";
import {
    analyzeForBlunders,
    checkDeviation,
    fetchNewGames,
    fetchRecentGames,
    type LoadedRepertoire,
    loadRepertoire,
    userColorIn,
} from "@/utils/trainer/runner";
import { coachSettingsAtom } from "@/utils/coach/export";
import { gameKey, trainerSettingsAtom } from "@/utils/trainer/store";
import { accountForDatabase, syncAccountDatabase } from "@/utils/trainer/sync";
import { useCoachExport } from "./CoachExportSection";
import { useTrainerData } from "./useTrainerData";

export type RunMode = "full" | "repertoire";

export interface RunProgress {
    done: number;
    total: number;
    label: string;
}

/** Runs the engine pass and/or repertoire check over the user's games. */
export function useAnalyzeRun({ onDone }: { onDone: (mode: RunMode) => void }) {
    const { data, update } = useTrainerData();
    const settings = useAtomValue(trainerSettingsAtom);
    const sessions = useAtomValue(sessionsAtom);
    const engines = useAtomValue(enginesAtom);
    const coachSettings = useAtomValue(coachSettingsAtom);
    const { runExport: runCoachExport, ready: coachReady } = useCoachExport();
    const localEngines = useMemo(
        () => (engines ?? []).filter((e): e is LocalEngine => e.type === "local"),
        [engines],
    );
    const [running, setRunning] = useState<null | RunMode>(null);
    const [progress, setProgress] = useState<RunProgress>({ done: 0, total: 0, label: "" });
    const cancelled = useRef(false);
    const currentAnalysis = useRef<string | null>(null);

    const scope = settings.scope ?? "new";
    const account = settings.database ? accountForDatabase(settings.database, sessions) : null;
    const accountLabel = account?.type === "lichess" ? "Lichess" : "Chess.com";
    const engine =
        localEngines.find((e) => e.id === settings.engine) ?? localEngines[0] ?? undefined;
    const ready = !!settings.database && !!settings.player.trim();

    async function run(mode: RunMode) {
        const db = settings.database;
        const player = settings.player.trim();
        if (!db || !player) {
            notifications.show({
                color: "red",
                message: "Pick a database and your username in Settings.",
            });
            return;
        }
        if (mode === "full" && !engine) {
            notifications.show({
                color: "red",
                message: "Install a local engine (Stockfish) first.",
            });
            return;
        }
        if (mode === "repertoire" && !settings.whiteRepertoire && !settings.blackRepertoire) {
            notifications.show({ color: "red", message: "Pick a repertoire file in Settings." });
            return;
        }

        cancelled.current = false;
        setRunning(mode);
        setProgress({ done: 0, total: 0, label: "" });
        let blunderTotal = 0;
        let analyzedNow = 0;
        let downloaded: number | null = null;
        try {
            if ((settings.syncFirst ?? true) && account) {
                setProgress({
                    done: 0,
                    total: 0,
                    label: `Downloading new games from ${accountLabel}`,
                });
                try {
                    downloaded = await syncAccountDatabase(db, account);
                } catch (e) {
                    notifications.show({
                        color: "yellow",
                        title: `Could not download from ${accountLabel}`,
                        message: `${String(e)}. Using the games already in the database.`,
                    });
                }
            }
            if (cancelled.current) return;

            const analyzedInDb = Object.values(data?.games ?? {}).some(
                (g) => g.db === db && g.analyzedAt,
            );
            const newOnly = mode === "full" && scope === "new";
            setProgress({ done: 0, total: 0, label: "Finding games" });
            const games = newOnly
                ? await fetchNewGames(
                      db,
                      player,
                      (g) => !!data?.games[gameKey(db, g.id)]?.analyzedAt,
                      analyzedInDb ? 500 : settings.gameCount,
                  )
                : await fetchRecentGames(db, player, settings.gameCount);
            const synced =
                downloaded === null
                    ? ""
                    : `Downloaded ${downloaded} new games from ${accountLabel}. `;
            if (games.length === 0) {
                notifications.show({
                    color: "yellow",
                    title: newOnly ? "No new games" : undefined,
                    message: newOnly
                        ? `${synced}Every game of "${player}" in this database is already analyzed.${
                              account?.type === "lichess"
                                  ? " Lichess downloads include rated games only."
                                  : ""
                          }`
                        : `No games found for "${player}" in this database. Check the exact username.`,
                });
                return;
            }
            const reps: Record<"white" | "black", LoadedRepertoire | null> = {
                white: settings.whiteRepertoire
                    ? await loadRepertoire(settings.whiteRepertoire)
                    : null,
                black: settings.blackRepertoire
                    ? await loadRepertoire(settings.blackRepertoire)
                    : null,
            };

            for (let i = 0; i < games.length; i++) {
                if (cancelled.current) break;
                const game = games[i];
                setProgress({
                    done: i,
                    total: games.length,
                    label: `${game.white} vs ${game.black}`,
                });
                const color = userColorIn(game, player);
                if (!color) continue;
                const key = gameKey(db, game.id);
                const existing = data?.games[key];

                const rep = reps[color];
                let deviation: DeviationResult | null = existing?.deviation ?? null;
                if (rep) deviation = checkDeviation(game, color, rep);

                let blunders: TrainerBlunder[] | null = existing?.blunders ?? null;
                let analyzedAt = existing?.analyzedAt ?? null;
                if (mode === "full" && engine && (!analyzedAt || scope === "reanalyze")) {
                    const id = `trainer_${game.id}_${Date.now()}`;
                    currentAnalysis.current = id;
                    try {
                        blunders = await analyzeForBlunders({
                            db,
                            game,
                            userColor: color,
                            engine,
                            settings,
                            analysisId: id,
                        });
                        analyzedAt = Date.now();
                        analyzedNow++;
                    } catch (e) {
                        if (cancelled.current) break;
                        notifications.show({
                            color: "red",
                            title: "Analysis failed",
                            message: `${game.white} vs ${game.black}: ${String(e)}`,
                        });
                    } finally {
                        currentAnalysis.current = null;
                    }
                }
                blunderTotal += blunders?.length ?? 0;

                update((prev) => ({
                    ...prev,
                    games: {
                        ...prev.games,
                        [key]: {
                            key,
                            db,
                            game,
                            userColor: color,
                            analyzedAt,
                            blunders,
                            deviation,
                            repertoireFile: rep?.path ?? existing?.repertoireFile ?? null,
                        },
                    },
                }));
            }
            if (!cancelled.current) {
                notifications.show({
                    color: "green",
                    title: "Done",
                    message:
                        mode === "full"
                            ? `${synced}Analyzed ${analyzedNow} of ${games.length} games. ${blunderTotal} mistakes in these games.`
                            : `${synced}Checked ${games.length} games against your repertoire.`,
                });
                if (mode === "repertoire" || analyzedNow > 0) onDone(mode);
                if (coachSettings.autoExport && coachReady) {
                    await runCoachExport({ quiet: true });
                }
            }
        } catch (e) {
            notifications.show({ color: "red", title: "Error", message: String(e) });
        } finally {
            setRunning(null);
        }
    }

    async function stop() {
        cancelled.current = true;
        if (currentAnalysis.current) {
            await commands.cancelAnalysis(currentAnalysis.current);
        }
    }

    return { run, stop, running, progress, ready, scope, account, localEngines, engine };
}
