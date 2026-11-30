import { Alert, Badge, Button, Group, Paper, Select, Stack, Table, Text } from "@mantine/core";
import { IconPuzzle } from "@tabler/icons-react";
import { useNavigate } from "@tanstack/react-router";
import { useAtom, useSetAtom } from "jotai";
import useSWR from "swr";
import { commands } from "@/bindings";
import {
  activeTabAtom,
  autoStartPuzzleTabsAtom,
  puzzleRatingRangeAtom,
  puzzleThemeAtom,
  selectedPuzzleDbAtom,
  tabsAtom,
} from "@/state/atoms";
import { formatThemeLabel } from "@/utils/format";
import { getPuzzleDatabases } from "@/utils/puzzles";
import { createTab } from "@/utils/tabs";
import { effectiveCategory, effectiveTheme, type TrainerBlunder } from "@/utils/trainer/blunders";
import { CATEGORY_INFO } from "@/utils/trainer/classify";
import { recommendThemes, THEME_DESCRIPTIONS } from "@/utils/trainer/themes";

const RATING_PRESETS: { value: string; label: string; range: [number, number] }[] = [
  { value: "600", label: "600–1100", range: [600, 1100] },
  { value: "800", label: "800–1300", range: [800, 1300] },
  { value: "1000", label: "1000–1500", range: [1000, 1500] },
  { value: "1200", label: "1200–1700", range: [1200, 1700] },
  { value: "1400", label: "1400–1900", range: [1400, 1900] },
  { value: "1600", label: "1600–2100", range: [1600, 2100] },
];

export default function PracticePuzzles({ blunders }: { blunders: TrainerBlunder[] }) {
  const navigate = useNavigate();
  const [, setTabs] = useAtom(tabsAtom);
  const setActiveTab = useSetAtom(activeTabAtom);
  const [selectedDb, setSelectedDb] = useAtom(selectedPuzzleDbAtom);
  const setTheme = useSetAtom(puzzleThemeAtom);
  const [ratingRange, setRatingRange] = useAtom(puzzleRatingRangeAtom);
  const setAutoStart = useSetAtom(autoStartPuzzleTabsAtom);

  const { data: dbs, isLoading } = useSWR("trainer-puzzle-dbs", () => getPuzzleDatabases());
  const db = dbs?.find((d) => d.path === selectedDb)?.path ?? dbs?.[0]?.path ?? null;
  const { data: themes } = useSWR(db ? ["trainer-puzzle-themes", db] : null, async () => {
    const res = await commands.getPuzzleThemes(db!);
    return res.status === "ok" ? res.data : null;
  });

  const recs = recommendThemes(
    blunders.map((b) => ({ category: effectiveCategory(b), theme: effectiveTheme(b) })),
    themes ?? undefined,
  ).slice(0, 6);
  const preset = RATING_PRESETS.find(
    (p) => p.range[0] === ratingRange[0] && p.range[1] === ratingRange[1],
  );

  async function practice(theme: string) {
    if (!db) return;
    setSelectedDb(db);
    setTheme(theme);
    const tabId = await createTab({
      tab: { name: `Puzzles: ${formatThemeLabel(theme)}`, type: "puzzles" },
      setTabs,
      setActiveTab,
    });
    setAutoStart((tabs) => [...tabs, tabId]);
    navigate({ to: "/" });
  }

  return (
    <Paper withBorder p="md">
      <Group justify="space-between" mb="xs">
        <Stack gap={0}>
          <Text fw={600}>Practice similar puzzles</Text>
          <Text size="sm" c="dimmed">
            Lichess puzzle themes that match your mistakes, most frequent first.
          </Text>
        </Stack>
        <Select
          label="Puzzle rating"
          size="xs"
          w={130}
          data={RATING_PRESETS.map((p) => ({ value: p.value, label: p.label }))}
          value={preset?.value ?? null}
          placeholder={`${ratingRange[0]}–${ratingRange[1]}`}
          onChange={(v) => {
            const p = RATING_PRESETS.find((x) => x.value === v);
            if (p) setRatingRange(p.range);
          }}
        />
      </Group>

      {!isLoading && (dbs?.length ?? 0) === 0 ? (
        <Alert color="yellow" variant="light">
          No puzzle database installed. Open a new tab, choose Puzzles, and add the Lichess puzzle
          database. Then come back here.
        </Alert>
      ) : themes === null ? (
        <Alert color="yellow" variant="light">
          This puzzle database has no themes. Download the latest Lichess puzzle database from the
          Puzzles tab.
        </Alert>
      ) : recs.length === 0 ? (
        <Text size="sm" c="dimmed">
          No matching themes yet. Analyze more games.
        </Text>
      ) : (
        <Table>
          <Table.Tbody>
            {recs.map((r) => (
              <Table.Tr key={r.theme}>
                <Table.Td>
                  <Text fw={600}>{formatThemeLabel(r.theme)}</Text>
                  {THEME_DESCRIPTIONS[r.theme] && (
                    <Text size="xs" c="dimmed">
                      {THEME_DESCRIPTIONS[r.theme]}
                    </Text>
                  )}
                </Table.Td>
                <Table.Td>
                  <Group gap={4}>
                    {r.categories.map((c) => (
                      <Badge key={c} size="sm" variant="light" color={CATEGORY_INFO[c].color}>
                        {CATEGORY_INFO[c].label}
                      </Badge>
                    ))}
                  </Group>
                </Table.Td>
                <Table.Td>
                  <Text size="sm" c="dimmed" style={{ whiteSpace: "nowrap" }}>
                    {r.weight} {r.weight === 1 ? "mistake" : "mistakes"}
                  </Text>
                </Table.Td>
                <Table.Td>
                  <Button
                    size="xs"
                    leftSection={<IconPuzzle size="0.9rem" />}
                    onClick={() => practice(r.theme)}
                    disabled={!db}
                  >
                    Practice
                  </Button>
                </Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      )}
    </Paper>
  );
}
