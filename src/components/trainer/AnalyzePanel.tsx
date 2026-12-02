import {
  Alert,
  Autocomplete,
  Button,
  Checkbox,
  Group,
  NumberInput,
  Paper,
  Progress,
  SegmentedControl,
  Select,
  SimpleGrid,
  Stack,
  Text,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconInfoCircle, IconPlayerPlay, IconPlayerStop } from "@tabler/icons-react";
import { useAtom, useAtomValue } from "jotai";
import { useMemo, useRef, useState } from "react";
import useSWR from "swr";
import { commands } from "@/bindings";
import { enginesAtom, sessionsAtom } from "@/state/atoms";
import { getDatabases } from "@/utils/db";
import type { LocalEngine } from "@/utils/engines";
import type { Session } from "@/utils/session";
import type { TrainerBlunder } from "@/utils/trainer/blunders";
import type { DeviationResult } from "@/utils/trainer/deviation";
import {
  analyzeForBlunders,
  checkDeviation,
  fetchNewGames,
  fetchRecentGames,
  type LoadedRepertoire,
  listRepertoireFiles,
  loadRepertoire,
  userColorIn,
} from "@/utils/trainer/runner";
import { gameKey, trainerSettingsAtom } from "@/utils/trainer/store";
import { accountForDatabase, syncAccountDatabase } from "@/utils/trainer/sync";
import { useTrainerData } from "./useTrainerData";

function sessionNames(sessions: Session[]): string[] {
  const names = sessions.flatMap((s) => [s.chessCom?.username, s.lichess?.username, s.player]);
  return Array.from(new Set(names.filter((n): n is string => !!n)));
}

const THRESHOLDS = [
  { value: "20", label: "Blunders only (20%+ win chance lost)" },
  { value: "15", label: "Blunders and serious mistakes (15%+)" },
  { value: "10", label: "All mistakes (10%+)" },
];

export default function AnalyzePanel({ onDone }: { onDone: () => void }) {
  const { data, update } = useTrainerData();
  const [settings, setSettings] = useAtom(trainerSettingsAtom);
  const sessions = useAtomValue(sessionsAtom);
  const engines = useAtomValue(enginesAtom);
  const localEngines = useMemo(
    () => (engines ?? []).filter((e): e is LocalEngine => e.type === "local"),
    [engines],
  );
  const { data: databases = [] } = useSWR("databases", () => getDatabases());
  const { data: repertoires = [] } = useSWR("trainer-repertoires", () => listRepertoireFiles());

  const [reanalyze, setReanalyze] = useState(false);
  const [running, setRunning] = useState<null | "full" | "repertoire">(null);
  const [progress, setProgress] = useState({ done: 0, total: 0, label: "" });
  const cancelled = useRef(false);
  const currentAnalysis = useRef<string | null>(null);

  const dbOptions = databases
    .filter((db) => db.type === "success")
    .map((db) => ({ value: db.file, label: db.type === "success" ? db.title || db.filename : "" }));
  const repOptions = repertoires.map((f) => ({ value: f.path, label: f.name }));
  const names = sessionNames(sessions);
  const engineId =
    localEngines.find((e) => e.id === settings.engine)?.id ?? localEngines[0]?.id ?? null;

  const analyzedCount = data ? Object.values(data.games).filter((g) => g.analyzedAt).length : 0;
  const scope = settings.scope ?? "new";
  const syncFirst = settings.syncFirst ?? true;
  const account = settings.database ? accountForDatabase(settings.database, sessions) : null;
  const accountLabel = account?.type === "lichess" ? "Lichess" : "Chess.com";

  async function run(mode: "full" | "repertoire") {
    const db = settings.database;
    const player = settings.player.trim();
    const engine = localEngines.find((e) => e.id === engineId);
    if (!db || !player) {
      notifications.show({ color: "red", message: "Pick a database and enter your username." });
      return;
    }
    if (mode === "full" && !engine) {
      notifications.show({ color: "red", message: "Install a local engine (Stockfish) first." });
      return;
    }
    if (mode === "repertoire" && !settings.whiteRepertoire && !settings.blackRepertoire) {
      notifications.show({ color: "red", message: "Pick at least one repertoire file." });
      return;
    }

    cancelled.current = false;
    setRunning(mode);
    setProgress({ done: 0, total: 0, label: "" });
    let blunderTotal = 0;
    let analyzedNow = 0;
    let downloaded: number | null = null;
    try {
      if (syncFirst && account) {
        setProgress({ done: 0, total: 0, label: `Downloading new games from ${accountLabel}` });
        try {
          downloaded = await syncAccountDatabase(db, account);
        } catch (e) {
          notifications.show({
            color: "yellow",
            title: `Could not download from ${accountLabel}`,
            message: `${String(e)}. Analyzing the games already in the database.`,
          });
        }
      }
      if (cancelled.current) return;

      const analyzedInDb = Object.values(data?.games ?? {}).some(
        (g) => g.db === db && g.analyzedAt,
      );
      const newOnly = mode === "full" && scope === "new";
      const games = newOnly
        ? await fetchNewGames(
            db,
            player,
            (g) => !!data?.games[gameKey(db, g.id)]?.analyzedAt,
            analyzedInDb ? 500 : settings.gameCount,
          )
        : await fetchRecentGames(db, player, settings.gameCount);
      const synced =
        downloaded === null ? "" : `Downloaded ${downloaded} new games from ${accountLabel}. `;
      if (games.length === 0) {
        notifications.show({
          color: "yellow",
          title: newOnly ? "No new games" : undefined,
          message: newOnly
            ? `${synced}Every game of "${player}" in this database is already analyzed.${
                account?.type === "lichess" ? " Lichess downloads include rated games only." : ""
              }`
            : `No games found for "${player}" in this database. Check the exact username.`,
        });
        return;
      }
      const reps: Record<"white" | "black", LoadedRepertoire | null> = {
        white: settings.whiteRepertoire ? await loadRepertoire(settings.whiteRepertoire) : null,
        black: settings.blackRepertoire ? await loadRepertoire(settings.blackRepertoire) : null,
      };

      for (let i = 0; i < games.length; i++) {
        if (cancelled.current) break;
        const game = games[i];
        setProgress({ done: i, total: games.length, label: `${game.white} vs ${game.black}` });
        const color = userColorIn(game, player);
        if (!color) continue;
        const key = gameKey(db, game.id);
        const existing = data?.games[key];

        const rep = reps[color];
        let deviation: DeviationResult | null = existing?.deviation ?? null;
        if (rep) deviation = checkDeviation(game, color, rep);

        let blunders: TrainerBlunder[] | null = existing?.blunders ?? null;
        let analyzedAt = existing?.analyzedAt ?? null;
        if (mode === "full" && engine && (!analyzedAt || (reanalyze && scope === "recent"))) {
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
      setProgress((p) => ({ ...p, done: p.total, label: "" }));
      if (!cancelled.current) {
        notifications.show({
          color: "green",
          title: "Done",
          message:
            mode === "full"
              ? `${synced}Analyzed ${analyzedNow} of ${games.length} games. ${blunderTotal} mistakes in these games.`
              : `${synced}Checked ${games.length} games against your repertoire.`,
        });
        if (mode === "full" && analyzedNow > 0) onDone();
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

  return (
    <Stack maw={900}>
      <Alert icon={<IconInfoCircle />} variant="light">
        Import your games first under User (chess.com or Lichess). Then pick that database here.
        Stockfish analyzes each of your recent games, finds the moves where you lost the most, and
        tags each one by cause. Analyzed games are saved. With "New games since last run", the
        button downloads your latest games and analyzes every game you played since the last run.
      </Alert>

      <Paper withBorder p="md">
        <Stack>
          <Text fw={600}>Games</Text>
          <SimpleGrid cols={{ base: 1, sm: 3 }}>
            <Select
              label="Database"
              placeholder="Your games database"
              data={dbOptions}
              value={settings.database}
              onChange={(v) => setSettings({ ...settings, database: v })}
              searchable
            />
            <Autocomplete
              label="Your username"
              placeholder="As it appears in the games"
              data={names}
              value={settings.player}
              onChange={(v) => setSettings({ ...settings, player: v })}
            />
            <NumberInput
              label={scope === "new" ? "Games on the first run" : "Recent games"}
              description={
                scope === "new" ? "Later runs analyze every game since the last run" : undefined
              }
              min={1}
              max={500}
              value={settings.gameCount}
              onChange={(v) => setSettings({ ...settings, gameCount: Number(v) || 20 })}
            />
          </SimpleGrid>
          <SegmentedControl
            w="fit-content"
            value={scope}
            onChange={(v) => setSettings({ ...settings, scope: v as "new" | "recent" })}
            data={[
              { value: "new", label: "New games since last run" },
              { value: "recent", label: "Most recent games" },
            ]}
          />
          {account && (
            <Checkbox
              label={`Download new games from ${accountLabel} first`}
              checked={syncFirst}
              onChange={(e) => setSettings({ ...settings, syncFirst: e.currentTarget.checked })}
            />
          )}

          <Text fw={600} mt="sm">
            Engine
          </Text>
          <SimpleGrid cols={{ base: 1, sm: 3 }}>
            <Select
              label="Engine"
              data={localEngines.map((e) => ({ value: e.id, label: e.name }))}
              value={engineId}
              onChange={(v) => v && setSettings({ ...settings, engine: v })}
              allowDeselect={false}
            />
            <NumberInput
              label="Time per move (ms)"
              description="300 ms analyzes a 40-move game in about 25 seconds"
              min={50}
              step={100}
              value={settings.goMode.c}
              onChange={(v) =>
                setSettings({ ...settings, goMode: { t: "Time", c: Number(v) || 300 } })
              }
            />
            <Select
              label="What counts as a mistake"
              data={THRESHOLDS}
              value={String(settings.threshold)}
              onChange={(v) => v && setSettings({ ...settings, threshold: Number(v) })}
              allowDeselect={false}
            />
          </SimpleGrid>

          <Text fw={600} mt="sm">
            Repertoire (optional)
          </Text>
          <SimpleGrid cols={{ base: 1, sm: 2 }}>
            <Select
              label="White repertoire"
              placeholder="Repertoire file for your White games"
              data={repOptions}
              value={settings.whiteRepertoire}
              onChange={(v) => setSettings({ ...settings, whiteRepertoire: v })}
              clearable
            />
            <Select
              label="Black repertoire"
              placeholder="Repertoire file for your Black games"
              data={repOptions}
              value={settings.blackRepertoire}
              onChange={(v) => setSettings({ ...settings, blackRepertoire: v })}
              clearable
            />
          </SimpleGrid>
          {repOptions.length === 0 && (
            <Text size="xs" c="dimmed">
              No repertoire files found. Create one under Files with the type "Repertoire".
            </Text>
          )}

          {scope === "recent" && (
            <Checkbox
              label="Re-analyze games that were already analyzed"
              checked={reanalyze}
              onChange={(e) => setReanalyze(e.currentTarget.checked)}
            />
          )}

          <Group>
            <Button
              leftSection={<IconPlayerPlay size="1rem" />}
              onClick={() => run("full")}
              loading={running === "full"}
              disabled={running !== null}
            >
              Analyze games
            </Button>
            <Button
              variant="default"
              onClick={() => run("repertoire")}
              loading={running === "repertoire"}
              disabled={running !== null}
            >
              Repertoire check only
            </Button>
            {running && (
              <Button
                color="red"
                variant="light"
                leftSection={<IconPlayerStop size="1rem" />}
                onClick={stop}
              >
                Stop
              </Button>
            )}
          </Group>

          {running && progress.total === 0 && progress.label && (
            <Text size="sm" c="dimmed">
              {progress.label}…
            </Text>
          )}
          {running && progress.total > 0 && (
            <Stack gap={4}>
              <Progress value={(progress.done / progress.total) * 100} animated />
              <Text size="sm" c="dimmed">
                Game {Math.min(progress.done + 1, progress.total)} of {progress.total}:{" "}
                {progress.label}
              </Text>
            </Stack>
          )}
          <Text size="sm" c="dimmed">
            {analyzedCount} games analyzed so far.
          </Text>
        </Stack>
      </Paper>
    </Stack>
  );
}
