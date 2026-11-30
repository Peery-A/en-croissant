import {
  ActionIcon,
  Badge,
  Group,
  Paper,
  SegmentedControl,
  SimpleGrid,
  Stack,
  Table,
  Text,
  Tooltip,
} from "@mantine/core";
import { IconExternalLink } from "@tabler/icons-react";
import { useAtom } from "jotai";
import { useMemo } from "react";
import type { DeviationResult } from "@/utils/trainer/deviation";
import { fenKey } from "@/utils/trainer/games";
import { type TrainerGame, trainerSideAtom } from "@/utils/trainer/store";
import { useOpenGameTab } from "./trainerTabs";
import { useTrainerData } from "./useTrainerData";

/** "7. Bc4" or "7... Nf6", using the move number and side to move from the FEN. */
function labelFromFen(fen: string, san: string | null): string {
  const parts = fen.split(" ");
  const black = parts[1] === "b";
  const num = parts[5] ?? "?";
  return `${num}${black ? "..." : "."} ${san ?? ""}`.trim();
}

interface Group_ {
  key: string;
  fen: string;
  played: string | null;
  expected: string[];
  games: TrainerGame[];
}

function groupDeviations(games: TrainerGame[]): Group_[] {
  const map = new Map<string, Group_>();
  for (const g of games) {
    const d = g.deviation!;
    const key = `${fenKey(d.fen)}|${d.played}`;
    const entry = map.get(key) ?? {
      key,
      fen: d.fen,
      played: d.played,
      expected: d.expected,
      games: [],
    };
    entry.games.push(g);
    map.set(key, entry);
  }
  return Array.from(map.values()).sort((a, b) => b.games.length - a.games.length);
}

export default function RepertoirePanel() {
  const { data } = useTrainerData();
  const [side, setSide] = useAtom(trainerSideAtom);
  const openGame = useOpenGameTab();

  const games = useMemo(
    () =>
      Object.values(data?.games ?? {}).filter(
        (g) =>
          g.deviation &&
          g.deviation.kind !== "not_applicable" &&
          (side === "all" || g.userColor === side),
      ),
    [data, side],
  );

  if (games.length === 0) {
    return (
      <Text c="dimmed">
        No games checked against a repertoire yet. Pick your repertoire files on the "Analyze games"
        tab and run "Repertoire check only" (no engine needed) or "Analyze games".
      </Text>
    );
  }

  const byKind = (k: DeviationResult["kind"]) => games.filter((g) => g.deviation!.kind === k);
  const mine = byKind("you");
  const theirs = byKind("opponent");
  const ended = byKind("end_of_prep");
  const inBook = byKind("in_book");
  const avgPrepMoves =
    ended.length + mine.length + theirs.length > 0
      ? [...ended, ...mine, ...theirs].reduce((acc, g) => acc + g.deviation!.ply, 0) /
        (ended.length + mine.length + theirs.length) /
        2
      : 0;

  // Mistakes made within 5 of your moves after the game left your repertoire.
  const leftBook = [...mine, ...theirs, ...ended].filter((g) => g.blunders);
  const soonAfter = leftBook.filter((g) =>
    (g.blunders ?? []).some((b) => b.ply >= g.deviation!.ply && b.ply < g.deviation!.ply + 10),
  ).length;

  return (
    <Stack>
      <SegmentedControl
        w="fit-content"
        value={side}
        onChange={(v) => setSide(v as typeof side)}
        data={[
          { value: "all", label: "All games" },
          { value: "white", label: "As White" },
          { value: "black", label: "As Black" },
        ]}
      />
      <SimpleGrid cols={{ base: 2, sm: 4 }}>
        <Stat label="You left the repertoire" value={mine.length} color="red" />
        <Stat label="Opponent left it" value={theirs.length} color="yellow" />
        <Stat label="Prep ran out" value={ended.length} color="blue" />
        <Stat label="Stayed in book" value={inBook.length} color="green" />
      </SimpleGrid>
      <Paper withBorder p="md">
        <Text>
          {games.length} games checked. On average the game left your prepared moves around move{" "}
          {Math.round(avgPrepMoves) + 1}.
          {leftBook.length > 0 &&
            ` In ${soonAfter} of ${leftBook.length} analyzed games you made a mistake within 5 moves of leaving your repertoire.`}
        </Text>
      </Paper>

      <DeviationTable
        title="Where you played a different move than your repertoire"
        subtitle="Grouped by position. Repeated entries are the lines to review first."
        groups={groupDeviations(mine)}
        playedLabel="You played"
        expectedLabel="Your repertoire"
        onOpen={(g) => openGame(g, g.deviation!.ply)}
      />
      <DeviationTable
        title="Gaps in your repertoire"
        subtitle="Opponent moves your repertoire does not cover. Add the frequent ones."
        groups={groupDeviations(theirs)}
        playedLabel="Opponent played"
        expectedLabel="Your repertoire covers"
        onOpen={(g) => openGame(g, g.deviation!.ply)}
      />
    </Stack>
  );
}

function DeviationTable({
  title,
  subtitle,
  groups,
  playedLabel,
  expectedLabel,
  onOpen,
}: {
  title: string;
  subtitle: string;
  groups: Group_[];
  playedLabel: string;
  expectedLabel: string;
  onOpen: (g: TrainerGame) => void;
}) {
  return (
    <Paper withBorder p="md">
      <Text fw={600}>{title}</Text>
      <Text size="sm" c="dimmed" mb="sm">
        {subtitle}
      </Text>
      {groups.length === 0 ? (
        <Text size="sm" c="dimmed">
          None.
        </Text>
      ) : (
        <Table striped>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>{playedLabel}</Table.Th>
              <Table.Th>{expectedLabel}</Table.Th>
              <Table.Th>Games</Table.Th>
              <Table.Th>Most recent</Table.Th>
              <Table.Th />
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {groups.map((grp) => {
              const recent = [...grp.games].sort((a, b) =>
                (b.game.date ?? "").localeCompare(a.game.date ?? ""),
              )[0];
              const opponent = recent.userColor === "white" ? recent.game.black : recent.game.white;
              return (
                <Table.Tr key={grp.key}>
                  <Table.Td>
                    <Text fw={600}>{labelFromFen(grp.fen, grp.played)}</Text>
                  </Table.Td>
                  <Table.Td>
                    <Group gap={4}>
                      {grp.expected.map((m) => (
                        <Badge key={m} variant="light">
                          {m}
                        </Badge>
                      ))}
                    </Group>
                  </Table.Td>
                  <Table.Td>{grp.games.length}</Table.Td>
                  <Table.Td>
                    <Text size="sm">vs {opponent}</Text>
                    <Text size="xs" c="dimmed">
                      {recent.game.date ?? ""}
                    </Text>
                  </Table.Td>
                  <Table.Td>
                    <Tooltip label="Open the game at this move">
                      <ActionIcon variant="subtle" onClick={() => onOpen(recent)}>
                        <IconExternalLink size="1rem" />
                      </ActionIcon>
                    </Tooltip>
                  </Table.Td>
                </Table.Tr>
              );
            })}
          </Table.Tbody>
        </Table>
      )}
    </Paper>
  );
}

function Stat({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <Paper withBorder p="md">
      <Text size="xs" c="dimmed" tt="uppercase" fw={600}>
        {label}
      </Text>
      <Text size="xl" fw={700} c={color}>
        {value}
      </Text>
    </Paper>
  );
}
