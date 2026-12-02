import {
  ActionIcon,
  Alert,
  Autocomplete,
  Badge,
  Button,
  Checkbox,
  Group,
  NumberInput,
  Paper,
  SegmentedControl,
  Select,
  SimpleGrid,
  Stack,
  Table,
  Text,
  Tooltip,
} from "@mantine/core";
import { useDebouncedValue } from "@mantine/hooks";
import { IconInfoCircle, IconSearch } from "@tabler/icons-react";
import { useNavigate } from "@tanstack/react-router";
import type { Color } from "chessops";
import { INITIAL_FEN } from "chessops/fen";
import { useAtom, useAtomValue, useSetAtom, useStore } from "jotai";
import { atomWithStorage } from "jotai/utils";
import { useMemo, useState } from "react";
import useSWR from "swr";
import {
  activeTabAtom,
  currentDbTabAtom,
  currentDbTypeAtom,
  currentLocalOptionsAtom,
  sessionsAtom,
  storedReferenceDbAtom,
  tabFamily,
  tabsAtom,
} from "@/state/atoms";
import { parsePGN } from "@/utils/chess";
import { getDatabases } from "@/utils/db";
import { createTab } from "@/utils/tabs";
import { parseGamePlies } from "@/utils/trainer/games";
import {
  aggregateOpponentReplies,
  formatLine,
  type OpponentReply,
  plyLabel,
  type ReplyCoverage,
  type ReplyGame,
  userScore,
} from "@/utils/trainer/openingReplies";
import { fetchRecentGames, loadRepertoire, userColorIn } from "@/utils/trainer/runner";
import { trainerSettingsAtom, trainerSideAtom } from "@/utils/trainer/store";

interface RepliesSettings {
  gameCount: number;
  maxMove: number;
  minGames: number;
  onlyGaps: boolean;
}

const repliesSettingsAtom = atomWithStorage<RepliesSettings>("trainer-replies-settings", {
  gameCount: 500,
  maxMove: 10,
  minGames: 2,
  onlyGaps: false,
});

const PAGE = 50;

const COVERAGE: Record<ReplyCoverage, { label: string; color: string; tip: string }> = {
  covered: { label: "In repertoire", color: "green", tip: "Your repertoire has this move." },
  gap: {
    label: "Not covered",
    color: "red",
    tip: "Your repertoire reaches this position but has no answer to this move.",
  },
  outside: {
    label: "Off repertoire",
    color: "gray",
    tip: "The game had already left your repertoire earlier in this line.",
  },
  none: { label: "No repertoire", color: "gray", tip: "No repertoire file picked for this side." },
};

async function loadReplyGames(db: string, player: string, count: number): Promise<ReplyGame[]> {
  const games = await fetchRecentGames(db, player, count);
  const out: ReplyGame[] = [];
  for (const g of games) {
    const color = userColorIn(g, player);
    if (!color) continue;
    const plies = parseGamePlies(g.moves, g.fen);
    out.push({
      sans: plies.sans,
      fens: plies.fens,
      userColor: color,
      score: userScore(g.result, color),
      date: g.date ?? null,
      gameId: g.id,
    });
  }
  return out;
}

export default function OpponentRepliesPanel() {
  const [settings, setSettings] = useAtom(trainerSettingsAtom);
  const [opts, setOpts] = useAtom(repliesSettingsAtom);
  const [side, setSide] = useAtom(trainerSideAtom);
  const [shown, setShown] = useState(PAGE);
  const sessions = useAtomValue(sessionsAtom);
  const openExplorer = useOpenExplorerTab();

  const { data: databases = [] } = useSWR("databases", () => getDatabases());
  const dbOptions = databases
    .filter((db) => db.type === "success")
    .map((db) => ({ value: db.file, label: db.type === "success" ? db.title || db.filename : "" }));
  const names = Array.from(
    new Set(
      sessions
        .flatMap((s) => [s.chessCom?.username, s.lichess?.username, s.player])
        .filter((n): n is string => !!n),
    ),
  );

  const [player] = useDebouncedValue(settings.player.trim(), 400);
  const [gameCount] = useDebouncedValue(opts.gameCount, 400);
  const {
    data: games,
    isLoading,
    error,
  } = useSWR(
    settings.database && player ? ["trainer-replies", settings.database, player, gameCount] : null,
    ([, db, p, n]) => loadReplyGames(db as string, p as string, n as number),
    { revalidateOnFocus: false },
  );

  const { data: repertoires } = useSWR(
    ["trainer-replies-reps", settings.whiteRepertoire, settings.blackRepertoire],
    async ([, w, b]) => ({
      white: w ? (await loadRepertoire(w)).index : undefined,
      black: b ? (await loadRepertoire(b)).index : undefined,
    }),
    { revalidateOnFocus: false },
  );

  const replies = useMemo(
    () =>
      games
        ? aggregateOpponentReplies(games, {
            maxPly: opts.maxMove * 2,
            repertoires: repertoires ?? {},
          })
        : [],
    [games, repertoires, opts.maxMove],
  );

  const hasRepertoire =
    side === "white"
      ? !!settings.whiteRepertoire
      : side === "black"
        ? !!settings.blackRepertoire
        : !!(settings.whiteRepertoire || settings.blackRepertoire);

  const rows = replies.filter(
    (r) =>
      (side === "all" || r.userColor === side) &&
      r.games >= opts.minGames &&
      (!opts.onlyGaps || !hasRepertoire || r.coverage === "gap"),
  );
  const sideGames = games?.filter((g) => side === "all" || g.userColor === side).length ?? 0;
  const gapCount = replies.filter(
    (r) =>
      (side === "all" || r.userColor === side) && r.coverage === "gap" && r.games >= opts.minGames,
  ).length;

  return (
    <Stack>
      <Alert icon={<IconInfoCircle />} variant="light">
        Every move your opponents chose in the opening, ranked by how often they chose it. Learn the
        lines at the top first. Pick repertoire files on the "Analyze games" tab to see which
        replies your repertoire does not cover yet.
      </Alert>

      <Paper withBorder p="md">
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
            data={names}
            value={settings.player}
            onChange={(v) => setSettings({ ...settings, player: v })}
          />
          <NumberInput
            label="Recent games"
            min={10}
            max={10000}
            step={100}
            value={opts.gameCount}
            onChange={(v) => {
              setOpts({ ...opts, gameCount: Number(v) || 500 });
              setShown(PAGE);
            }}
          />
          <NumberInput
            label="Up to move"
            min={1}
            max={40}
            value={opts.maxMove}
            onChange={(v) => setOpts({ ...opts, maxMove: Number(v) || 10 })}
          />
          <NumberInput
            label="Minimum games"
            description="Hide replies seen fewer times"
            min={1}
            value={opts.minGames}
            onChange={(v) => setOpts({ ...opts, minGames: Number(v) || 1 })}
          />
        </SimpleGrid>
      </Paper>

      <Group justify="space-between">
        <SegmentedControl
          value={side}
          onChange={(v) => {
            setSide(v as typeof side);
            setShown(PAGE);
          }}
          data={[
            { value: "all", label: "All games" },
            { value: "white", label: "As White" },
            { value: "black", label: "As Black" },
          ]}
        />
        <Checkbox
          label={`Only replies my repertoire does not cover${hasRepertoire ? ` (${gapCount})` : ""}`}
          disabled={!hasRepertoire}
          checked={opts.onlyGaps && hasRepertoire}
          onChange={(e) => setOpts({ ...opts, onlyGaps: e.currentTarget.checked })}
        />
      </Group>

      {!settings.database || !player ? (
        <Text c="dimmed">Pick your games database and enter your username.</Text>
      ) : error ? (
        <Text c="red">{String(error)}</Text>
      ) : isLoading || !games ? (
        <Text c="dimmed">Loading games…</Text>
      ) : games.length === 0 ? (
        <Text c="dimmed">No games found for "{player}" in this database.</Text>
      ) : (
        <Paper withBorder p="md">
          <Text size="sm" c="dimmed" mb="sm">
            {sideGames} games, opponent moves up to move {opts.maxMove}. {rows.length} replies
            shown.
          </Text>
          <Table striped highlightOnHover>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>#</Table.Th>
                <Table.Th>Line</Table.Th>
                <Table.Th>Opponent played</Table.Th>
                <Table.Th>Games</Table.Th>
                <Table.Th>Your score</Table.Th>
                <Table.Th>Repertoire</Table.Th>
                <Table.Th />
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {rows.slice(0, shown).map((r, i) => (
                <ReplyRow
                  key={r.id}
                  rank={i + 1}
                  reply={r}
                  showSide={side === "all"}
                  onOpen={openExplorer}
                />
              ))}
            </Table.Tbody>
          </Table>
          {rows.length > shown && (
            <Button variant="subtle" mt="sm" onClick={() => setShown(shown + PAGE)}>
              Show {Math.min(PAGE, rows.length - shown)} more
            </Button>
          )}
        </Paper>
      )}
    </Stack>
  );
}

function ReplyRow({
  rank,
  reply: r,
  showSide,
  onOpen,
}: {
  rank: number;
  reply: OpponentReply;
  showSide: boolean;
  onOpen: (r: OpponentReply) => void;
}) {
  const scored = r.wins + r.draws + r.losses;
  const pct = scored ? Math.round(((r.wins + r.draws / 2) / scored) * 100) : null;
  const share = Math.round((r.games / r.positionGames) * 100);
  const cov = COVERAGE[r.coverage];
  return (
    <Table.Tr>
      <Table.Td>{rank}</Table.Td>
      <Table.Td>
        <Group gap={6} wrap="nowrap">
          {showSide && (
            <Badge size="xs" variant="outline" color={r.userColor === "white" ? "gray" : "dark"}>
              {r.userColor === "white" ? "W" : "B"}
            </Badge>
          )}
          <Text size="sm">{r.line.length ? formatLine(r.line) : "Start"}</Text>
        </Group>
      </Table.Td>
      <Table.Td>
        <Text fw={600}>{plyLabel(r.ply, r.reply)}</Text>
      </Table.Td>
      <Table.Td>
        <Text size="sm">
          {r.games}{" "}
          <Text span size="xs" c="dimmed">
            ({share}% of {r.positionGames})
          </Text>
        </Text>
      </Table.Td>
      <Table.Td>
        <Tooltip label={`${r.wins} won, ${r.draws} drawn, ${r.losses} lost`}>
          <Text
            size="sm"
            c={pct === null ? "dimmed" : pct >= 55 ? "green" : pct < 45 ? "red" : undefined}
          >
            {pct === null ? "–" : `${pct}%`}
          </Text>
        </Tooltip>
      </Table.Td>
      <Table.Td>
        <Tooltip
          label={
            r.coverage === "gap" && r.repertoireMoves.length
              ? `${cov.tip} Covered: ${r.repertoireMoves.join(", ")}`
              : cov.tip
          }
        >
          <Badge variant="light" color={cov.color}>
            {cov.label}
          </Badge>
        </Tooltip>
      </Table.Td>
      <Table.Td>
        <Tooltip label="Open this position with your games in the database explorer">
          <ActionIcon variant="subtle" onClick={() => onOpen(r)}>
            <IconSearch size="1rem" />
          </ActionIcon>
        </Tooltip>
      </Table.Td>
    </Table.Tr>
  );
}

/**
 * Opens an analysis tab at the position after the reply, with the database
 * panel showing the user's own games from the trainer database.
 */
function useOpenExplorerTab() {
  const navigate = useNavigate();
  const store = useStore();
  const setTabs = useSetAtom(tabsAtom);
  const setActiveTab = useSetAtom(activeTabAtom);
  const setReferenceDb = useSetAtom(storedReferenceDbAtom);
  const settings = useAtomValue(trainerSettingsAtom);

  return async (r: OpponentReply) => {
    const sans = [...r.line, r.reply];
    const pgn = formatLine(sans);
    const headers = (await parsePGN(pgn)).headers;
    if (settings.database) setReferenceDb(settings.database);
    const color: Color = r.userColor;
    const tabId = await createTab({
      tab: { name: plyLabel(r.ply, r.reply), type: "analysis" },
      setTabs,
      setActiveTab,
      pgn,
      headers,
      position: Array<number>(sans.length).fill(0),
    });
    store.set(activeTabAtom, tabId);
    store.set(tabFamily(tabId), "database");
    store.set(currentDbTypeAtom, "local");
    store.set(currentDbTabAtom, "stats");
    store.set(currentLocalOptionsAtom, (prev) => ({
      ...prev,
      position: { fen: INITIAL_FEN, type_: "exact" },
      player1: color === "white" ? settings.player.trim() : undefined,
      player2: color === "black" ? settings.player.trim() : undefined,
      outcome: undefined,
    }));
    void navigate({ to: "/" });
  };
}
