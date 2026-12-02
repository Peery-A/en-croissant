import {
  ActionIcon,
  Alert,
  Badge,
  Button,
  Group,
  Menu,
  Progress,
  SimpleGrid,
  Stack,
  Table,
  Text,
  Tooltip,
  UnstyledButton,
} from "@mantine/core";
import { IconCheck, IconExternalLink, IconPencil, IconTarget } from "@tabler/icons-react";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { useMemo } from "react";
import { effectiveCategory, type TrainerBlunder } from "@/utils/trainer/blunders";
import { BLUNDER_CATEGORIES, type BlunderCategory, CATEGORY_INFO } from "@/utils/trainer/classify";
import { isLearned } from "@/utils/trainer/srs";
import { countOutdated, drillCategoryAtom, trainerSideAtom } from "@/utils/trainer/store";
import { useOpenDrillTab, useOpenGameTab } from "./trainerTabs";
import { evalForPlayer, formatSeconds } from "./format";
import { EmptyState, Section, StatStrip, trainerSettingsOpenAtom } from "./ui";
import { useTrainerData } from "./useTrainerData";

const FAST_MOVE_SECONDS = 30;

function moveNumber(b: TrainerBlunder): number {
  return Number.parseInt(b.moveLabel, 10) || 0;
}

export default function MistakesPanel() {
  const { data, update } = useTrainerData();
  const side = useAtomValue(trainerSideAtom);
  const openSettings = useSetAtom(trainerSettingsOpenAtom);
  const openDrill = useOpenDrillTab();
  const [category, setCategory] = useAtom(drillCategoryAtom);
  const openGame = useOpenGameTab();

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
    return (
      <EmptyState
        action={
          <Button variant="default" onClick={() => openSettings(true)}>
            Open settings
          </Button>
        }
      >
        No analyzed games yet. Pick your games database and username in Settings, then press
        Analyze.
      </EmptyState>
    );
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
  const label =
    category === "all"
      ? "All mistakes"
      : CATEGORY_INFO[category as keyof typeof CATEGORY_INFO].label;

  return (
    <Stack>
      <StatStrip
        stats={[
          { label: "Games analyzed", value: games.length },
          { label: "Mistakes", value: total },
          { label: "Per game", value: (total / games.length).toFixed(1) },
          {
            label: `Played in under ${FAST_MOVE_SECONDS} s`,
            value: timed.length ? `${Math.round((fast.length / timed.length) * 100)}%` : "–",
          },
          { label: "Learned in drills", value: `${learned} / ${total}` },
        ]}
      />
      {outdated > 0 && (
        <Alert color="yellow" variant="light">
          {outdated} mistakes were analyzed before the latest tagging rules. In Settings, set "Games
          to analyze" to "re-analyze all" and run once.
        </Alert>
      )}

      <SimpleGrid cols={{ base: 1, md: 2 }}>
        <Section title="By cause" subtitle="Click a cause to filter the list below.">
          <Stack gap="xs">
            {counts.map(({ category: c, count }) => (
              <UnstyledButton key={c} onClick={() => setCategory(c === category ? "all" : c)}>
                <Tooltip label={CATEGORY_INFO[c].description} position="top-start" openDelay={400}>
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
        </Section>
        <Section title="By game phase">
          <Stack gap="xs">
            {phases.map((p) => (
              <Stack gap={2} key={p.label}>
                <Group justify="space-between">
                  <Text size="sm">{p.label}</Text>
                  <Text size="sm" c="dimmed">
                    {p.count} · {total ? Math.round((p.count / total) * 100) : 0}%
                  </Text>
                </Group>
                <Progress value={total ? (p.count / total) * 100 : 0} color="gray" />
              </Stack>
            ))}
          </Stack>
        </Section>
      </SimpleGrid>

      <Section
        title={`${label} (${filtered.length})`}
        actions={
          <>
            {category !== "all" && (
              <Button size="xs" variant="subtle" onClick={() => setCategory("all")}>
                Show all
              </Button>
            )}
            <Button
              size="xs"
              leftSection={<IconTarget size="0.9rem" />}
              onClick={() => openDrill(category, side)}
            >
              Drill these
            </Button>
          </>
        }
      >
        <Table highlightOnHover>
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
      </Section>
    </Stack>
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
