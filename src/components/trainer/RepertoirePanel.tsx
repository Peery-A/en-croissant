import { ActionIcon, Badge, Button, Group, Stack, Table, Text, Tooltip } from "@mantine/core";
import { IconExternalLink, IconRefresh } from "@tabler/icons-react";
import { useAtomValue, useSetAtom } from "jotai";
import { useMemo } from "react";
import type { DeviationResult } from "@/utils/trainer/deviation";
import { fenKey } from "@/utils/trainer/games";
import { type TrainerGame, trainerSettingsAtom, trainerSideAtom } from "@/utils/trainer/store";
import { useOpenGameTab } from "./trainerTabs";
import { EmptyState, Section, StatStrip, trainerSettingsOpenAtom } from "./ui";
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

export default function RepertoirePanel({
  onCheck,
  checking = false,
}: {
  /** Runs the repertoire check over your recent games (no engine). */
  onCheck?: () => void;
  checking?: boolean;
}) {
  const { data } = useTrainerData();
  const side = useAtomValue(trainerSideAtom);
  const settings = useAtomValue(trainerSettingsAtom);
  const openSettings = useSetAtom(trainerSettingsOpenAtom);
  const hasRepertoire = !!(settings.whiteRepertoire || settings.blackRepertoire);
  const checkButton = onCheck && (
    <Button
      size="xs"
      variant="default"
      leftSection={<IconRefresh size="0.9rem" />}
      onClick={hasRepertoire ? onCheck : () => openSettings(true)}
      loading={checking}
      disabled={checking}
    >
      Check recent games
    </Button>
  );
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
      <EmptyState
        action={
          hasRepertoire ? (
            checkButton
          ) : (
            <Button variant="default" onClick={() => openSettings(true)}>
              Open settings
            </Button>
          )
        }
      >
        {hasRepertoire
          ? "No games checked against your repertoire yet. The check needs no engine."
          : "Pick your White and Black repertoire files in Settings to see where your games leave your preparation."}
      </EmptyState>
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
      <StatStrip
        stats={[
          { label: "You left the repertoire", value: mine.length, color: "red" },
          { label: "Opponent left it", value: theirs.length, color: "yellow" },
          { label: "Prep ran out", value: ended.length, color: "blue" },
          { label: "Stayed in book", value: inBook.length, color: "green" },
        ]}
      />
      <Group justify="space-between" wrap="nowrap">
        <Text size="sm" c="dimmed">
          {games.length} games checked. Games left your preparation around move{" "}
          {Math.round(avgPrepMoves) + 1} on average.
          {leftBook.length > 0 &&
            ` In ${soonAfter} of ${leftBook.length} analyzed games you made a mistake within 5 moves of leaving it.`}
        </Text>
        {checkButton}
      </Group>

      <DeviationTable
        title="Where you left your repertoire"
        subtitle="Repeated positions are the lines to review first."
        groups={groupDeviations(mine)}
        playedLabel="You played"
        expectedLabel="Your repertoire"
        onOpen={(g) => openGame(g, g.deviation!.ply)}
      />
      <DeviationTable
        title="Gaps in your repertoire"
        subtitle="Opponent moves your repertoire does not answer."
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
    <Section title={title} subtitle={subtitle}>
      {groups.length === 0 ? (
        <Text size="sm" c="dimmed">
          None.
        </Text>
      ) : (
        <Table highlightOnHover>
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
    </Section>
  );
}
