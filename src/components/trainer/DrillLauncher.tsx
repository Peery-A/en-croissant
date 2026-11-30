import { Button, Group, Paper, Progress, Stack, Table, Text } from "@mantine/core";
import { IconTarget } from "@tabler/icons-react";
import { useAtomValue } from "jotai";
import { useMemo, useState } from "react";
import { BLUNDER_CATEGORIES, CATEGORY_INFO } from "@/utils/trainer/classify";
import { dueCounts } from "@/utils/trainer/drillQueue";
import { trainerSideAtom } from "@/utils/trainer/store";
import { useOpenDrillTab } from "./trainerTabs";
import { useTrainerData } from "./useTrainerData";

/**
 * Starts drills. Each drill opens as a tab on the board page, next to your
 * analysis tabs, so you can open a game and come back without losing your place.
 */
export default function DrillLauncher() {
  const { data } = useTrainerData();
  const side = useAtomValue(trainerSideAtom);
  const openDrill = useOpenDrillTab();
  const [now] = useState(() => Date.now());

  const counts = useMemo(() => {
    const blunders = Object.values(data?.games ?? {}).flatMap((g) => g.blunders ?? []);
    return dueCounts(blunders, data?.cards ?? {}, side, now);
  }, [data, side, now]);

  if (counts.total === 0) {
    return <Text c="dimmed">No mistakes to drill yet. Run "Analyze games" first.</Text>;
  }

  const rows = BLUNDER_CATEGORIES.filter((c) => counts.byCategory[c]?.total).sort(
    (a, b) => counts.byCategory[b].due - counts.byCategory[a].due,
  );

  return (
    <Stack maw={900}>
      <Paper withBorder p="md">
        <Group justify="space-between">
          <Stack gap={2}>
            <Text fw={600}>
              {counts.due} of {counts.total} positions due
              {side !== "all" ? ` (as ${side === "white" ? "White" : "Black"})` : ""}
            </Text>
            <Text size="sm" c="dimmed">
              Drills open as tabs on the board, next to your games. Open a game from the drill and
              switch back with the tab bar; the drill keeps your place.
            </Text>
          </Stack>
          <Button leftSection={<IconTarget size="1rem" />} onClick={() => openDrill("all", side)}>
            Drill all due
          </Button>
        </Group>
      </Paper>

      <Paper withBorder>
        <Table>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Cause</Table.Th>
              <Table.Th>Due</Table.Th>
              <Table.Th w="30%">Learned</Table.Th>
              <Table.Th />
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {rows.map((c) => {
              const { total, due } = counts.byCategory[c];
              return (
                <Table.Tr key={c}>
                  <Table.Td>
                    <Text size="sm" fw={600}>
                      {CATEGORY_INFO[c].label}
                    </Text>
                    <Text size="xs" c="dimmed">
                      {CATEGORY_INFO[c].description}
                    </Text>
                  </Table.Td>
                  <Table.Td>
                    <Text size="sm">
                      {due} / {total}
                    </Text>
                  </Table.Td>
                  <Table.Td>
                    <Progress
                      value={((total - due) / total) * 100}
                      color={CATEGORY_INFO[c].color}
                    />
                  </Table.Td>
                  <Table.Td>
                    <Button
                      size="xs"
                      variant={due ? "filled" : "default"}
                      onClick={() => openDrill(c, side)}
                    >
                      Drill
                    </Button>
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
