import {
  ActionIcon,
  Alert,
  Badge,
  Button,
  Group,
  Menu,
  Paper,
  Progress,
  SegmentedControl,
  SimpleGrid,
  Stack,
  Table,
  Text,
  Tooltip,
  UnstyledButton,
} from "@mantine/core";
import { IconCheck, IconExternalLink, IconPencil, IconTarget } from "@tabler/icons-react";
import { useNavigate } from "@tanstack/react-router";
import { useAtom, useSetAtom } from "jotai";
import { useMemo, useState } from "react";
import { activeTabAtom, tabsAtom } from "@/state/atoms";
import { createTab } from "@/utils/tabs";
import { effectiveCategory, type TrainerBlunder } from "@/utils/trainer/blunders";
import { BLUNDER_CATEGORIES, type BlunderCategory, CATEGORY_INFO } from "@/utils/trainer/classify";
import { isLearned } from "@/utils/trainer/srs";
import { countOutdated, drillCategoryAtom, type TrainerGame } from "@/utils/trainer/store";
import { evalForPlayer, formatSeconds } from "./format";
import PracticePuzzles from "./PracticePuzzles";
import { useTrainerData } from "./useTrainerData";

const FAST_MOVE_SECONDS = 30;

function moveNumber(b: TrainerBlunder): number {
  return Number.parseInt(b.moveLabel, 10) || 0;
}

export function useOpenGame() {
  const navigate = useNavigate();
  const [, setTabs] = useAtom(tabsAtom);
  const setActiveTab = useSetAtom(activeTabAtom);
  return async (g: TrainerGame, ply?: number) => {
    await createTab({
      tab: { name: `${g.game.white} - ${g.game.black}`, type: "analysis" },
      setTabs,
      setActiveTab,
      pgn: g.game.moves,
      headers: g.game,
      gameOrigin: { kind: "database", database: g.db, gameId: g.game.id },
      position: ply !== undefined ? Array(ply).fill(0) : undefined,
    });
    navigate({ to: "/" });
  };
}

export default function MistakesPanel({ onDrill }: { onDrill: () => void }) {
  const { data, update } = useTrainerData();
  const [side, setSide] = useState("all");
  const [category, setCategory] = useAtom(drillCategoryAtom);
  const openGame = useOpenGame();

  const games = useMemo(
    () =>
      Object.values(data?.games ?? {}).filter(
        (g) => g.analyzedAt && (side === "all" || g.userColor === side),
      ),
    [data, side],
  );
  const blunders = useMemo(
    () =>
      games
        .flatMap((g) => g.blunders ?? [])
        .sort((a, b) => (b.gameKey === a.gameKey ? a.ply - b.ply : b.id.localeCompare(a.id))),
    [games],
  );
  const gameByKey = useMemo(() => new Map(games.map((g) => [g.key, g])), [games]);

  function setCause(b: TrainerBlunder, cause: BlunderCategory | null) {
    update((prev) => {
      const game = prev.games[b.gameKey];
      if (!game?.blunders) return prev;
      const blunders = game.blunders.map((x) => {
        if (x.id !== b.id) return x;
        const { userCategory: _old, ...rest } = x;
        return cause && cause !== x.category ? { ...rest, userCategory: cause } : rest;
      });
      return { ...prev, games: { ...prev.games, [b.gameKey]: { ...game, blunders } } };
    });
  }

  if (games.length === 0) {
    return <Text c="dimmed">No analyzed games yet. Run "Analyze games" first.</Text>;
  }

  const counts = BLUNDER_CATEGORIES.map((c) => ({
    category: c,
    count: blunders.filter((b) => effectiveCategory(b) === c).length,
  }))
    .filter((c) => c.count > 0)
    .sort((a, b) => b.count - a.count);
  const total = blunders.length;
  const timed = blunders.filter((b) => b.timeSpent != null);
  const fast = timed.filter((b) => (b.timeSpent ?? 0) < FAST_MOVE_SECONDS);
  const phases = [
    { label: "Opening (moves 1–12)", count: blunders.filter((b) => moveNumber(b) <= 12).length },
    {
      label: "Middlegame (13–30)",
      count: blunders.filter((b) => moveNumber(b) > 12 && moveNumber(b) <= 30).length,
    },
    { label: "Late game (31+)", count: blunders.filter((b) => moveNumber(b) > 30).length },
  ];
  const outdated = countOutdated(data);
  const learned = blunders.filter((b) => isLearned(data?.cards[b.id])).length;
  const filtered =
    category === "all" ? blunders : blunders.filter((b) => effectiveCategory(b) === category);
  const top = counts[0];

  return (
    <Stack>
      <Group justify="space-between">
        <SegmentedControl
          value={side}
          onChange={setSide}
          data={[
            { value: "all", label: "All games" },
            { value: "white", label: "As White" },
            { value: "black", label: "As Black" },
          ]}
        />
        <Button leftSection={<IconTarget size="1rem" />} onClick={onDrill}>
          Drill{" "}
          {category === "all"
            ? "all mistakes"
            : CATEGORY_INFO[category as keyof typeof CATEGORY_INFO].label.toLowerCase()}
        </Button>
      </Group>

      <SimpleGrid cols={{ base: 2, sm: 4 }}>
        <Stat label="Games analyzed" value={games.length} />
        <Stat label="Mistakes" value={total} />
        <Stat label="Per game" value={(total / games.length).toFixed(1)} />
        <Stat label="Learned in drills" value={`${learned} / ${total}`} />
      </SimpleGrid>

      {outdated > 0 && (
        <Alert color="yellow" variant="light">
          {outdated} mistakes were analyzed before the latest tagging rules. Tick "Re-analyze games"
          on the Analyze games tab and run it once to re-tag them.
        </Alert>
      )}

      {top && (
        <Paper withBorder p="md">
          <Text>
            Your most common mistake: <b>{CATEGORY_INFO[top.category].label}</b> (
            {Math.round((top.count / total) * 100)}% of mistakes).{" "}
            {CATEGORY_INFO[top.category].description}
          </Text>
          {timed.length > 0 && (
            <Text mt="xs">
              {fast.length} of {timed.length} mistakes (
              {Math.round((fast.length / timed.length) * 100)}
              %) were played in under {FAST_MOVE_SECONDS} seconds.
            </Text>
          )}
        </Paper>
      )}

      <SimpleGrid cols={{ base: 1, md: 2 }}>
        <Paper withBorder p="md">
          <Group justify="space-between" mb="sm">
            <Text fw={600}>By cause</Text>
            {category !== "all" && (
              <Button size="compact-xs" variant="subtle" onClick={() => setCategory("all")}>
                Show all
              </Button>
            )}
          </Group>
          <Stack gap="xs">
            {counts.map(({ category: c, count }) => (
              <UnstyledButton key={c} onClick={() => setCategory(c === category ? "all" : c)}>
                <Tooltip label={CATEGORY_INFO[c].description} position="top-start">
                  <Stack
                    gap={2}
                    style={{ opacity: category === "all" || category === c ? 1 : 0.45 }}
                  >
                    <Group justify="space-between">
                      <Text size="sm">{CATEGORY_INFO[c].label}</Text>
                      <Text size="sm" c="dimmed">
                        {count} · {Math.round((count / total) * 100)}%
                      </Text>
                    </Group>
                    <Progress value={(count / total) * 100} color={CATEGORY_INFO[c].color} />
                  </Stack>
                </Tooltip>
              </UnstyledButton>
            ))}
          </Stack>
        </Paper>
        <Paper withBorder p="md">
          <Text fw={600} mb="sm">
            By game phase
          </Text>
          <Stack gap="xs">
            {phases.map((p) => (
              <Stack gap={2} key={p.label}>
                <Group justify="space-between">
                  <Text size="sm">{p.label}</Text>
                  <Text size="sm" c="dimmed">
                    {p.count} · {total ? Math.round((p.count / total) * 100) : 0}%
                  </Text>
                </Group>
                <Progress value={total ? (p.count / total) * 100 : 0} />
              </Stack>
            ))}
          </Stack>
        </Paper>
      </SimpleGrid>

      <PracticePuzzles blunders={blunders} />

      <Paper withBorder>
        <Table striped highlightOnHover>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Game</Table.Th>
              <Table.Th>Move</Table.Th>
              <Table.Th>Best</Table.Th>
              <Table.Th>Eval</Table.Th>
              <Table.Th>Cause</Table.Th>
              <Table.Th>Time</Table.Th>
              <Table.Th />
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {filtered.slice(0, 200).map((b) => {
              const g = gameByKey.get(b.gameKey);
              if (!g) return null;
              const opponent = g.userColor === "white" ? g.game.black : g.game.white;
              return (
                <Table.Tr key={b.id}>
                  <Table.Td>
                    <Text size="sm">vs {opponent}</Text>
                    <Text size="xs" c="dimmed">
                      {g.game.date ?? ""} · {g.game.result}
                    </Text>
                  </Table.Td>
                  <Table.Td>{b.moveLabel}</Table.Td>
                  <Table.Td>{b.bestSan}</Table.Td>
                  <Table.Td>
                    <Text size="sm" style={{ whiteSpace: "nowrap" }}>
                      {evalForPlayer(b.evalBefore, b.userColor)} →{" "}
                      {evalForPlayer(b.evalAfter, b.userColor)}
                    </Text>
                  </Table.Td>
                  <Table.Td>
                    <CauseMenu blunder={b} onChange={(c) => setCause(b, c)} />
                  </Table.Td>
                  <Table.Td>{formatSeconds(b.timeSpent)}</Table.Td>
                  <Table.Td>
                    <Tooltip label="Open the game at this move">
                      <ActionIcon variant="subtle" onClick={() => openGame(g, b.ply)}>
                        <IconExternalLink size="1rem" />
                      </ActionIcon>
                    </Tooltip>
                  </Table.Td>
                </Table.Tr>
              );
            })}
          </Table.Tbody>
        </Table>
      </Paper>
    </Stack>
  );
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <Paper withBorder p="md">
      <Text size="xs" c="dimmed" tt="uppercase" fw={600}>
        {label}
      </Text>
      <Text size="xl" fw={700}>
        {value}
      </Text>
    </Paper>
  );
}

function CauseMenu({
  blunder,
  onChange,
}: {
  blunder: TrainerBlunder;
  onChange: (cause: BlunderCategory | null) => void;
}) {
  const current = effectiveCategory(blunder);
  const edited = !!blunder.userCategory && blunder.userCategory !== blunder.category;
  return (
    <Menu position="bottom-start" withinPortal>
      <Menu.Target>
        <Tooltip label={edited ? "Changed by you. Click to change." : "Click to correct the cause"}>
          <Badge
            color={CATEGORY_INFO[current].color}
            variant="light"
            style={{ cursor: "pointer" }}
            rightSection={edited ? <IconPencil size="0.7rem" /> : undefined}
          >
            {CATEGORY_INFO[current].label}
          </Badge>
        </Tooltip>
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.Label>Cause of this mistake</Menu.Label>
        {BLUNDER_CATEGORIES.map((c) => (
          <Menu.Item
            key={c}
            onClick={() => onChange(c)}
            rightSection={c === current ? <IconCheck size="0.9rem" /> : undefined}
          >
            {CATEGORY_INFO[c].label}
          </Menu.Item>
        ))}
        {edited && (
          <>
            <Menu.Divider />
            <Menu.Item onClick={() => onChange(null)}>
              Reset to automatic ({CATEGORY_INFO[blunder.category].label})
            </Menu.Item>
          </>
        )}
      </Menu.Dropdown>
    </Menu>
  );
}
