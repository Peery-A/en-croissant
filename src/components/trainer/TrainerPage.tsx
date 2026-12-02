import {
  Button,
  Center,
  Group,
  Loader,
  Progress,
  ScrollArea,
  SegmentedControl,
  Stack,
  Tabs,
  Text,
  Title,
} from "@mantine/core";
import { IconPlayerPlay, IconPlayerStop, IconSettings } from "@tabler/icons-react";
import { useAtom, useAtomValue } from "jotai";
import useSWR from "swr";
import { getDatabases } from "@/utils/db";
import { trainerSettingsAtom, trainerSideAtom, trainerViewAtom } from "@/utils/trainer/store";
import MistakesPanel from "./MistakesPanel";
import OpponentRepliesPanel from "./OpponentRepliesPanel";
import PracticePanel from "./PracticePanel";
import RepertoirePanel from "./RepertoirePanel";
import TrainerSettingsDrawer from "./TrainerSettingsDrawer";
import { trainerSettingsOpenAtom } from "./ui";
import { useAnalyzeRun } from "./useAnalyzeRun";
import { useTrainerData } from "./useTrainerData";

const VIEWS = ["mistakes", "practice", "repertoire", "replies"];

export default function TrainerPage() {
  const { data } = useTrainerData();
  const [storedView, setView] = useAtom(trainerViewAtom);
  const view = VIEWS.includes(storedView) ? storedView : "mistakes";
  const [side, setSide] = useAtom(trainerSideAtom);
  const [settingsOpen, setSettingsOpen] = useAtom(trainerSettingsOpenAtom);
  const settings = useAtomValue(trainerSettingsAtom);
  const { data: databases = [] } = useSWR("databases", () => getDatabases());

  const runner = useAnalyzeRun({
    onDone: (mode) => setView(mode === "full" ? "mistakes" : "repertoire"),
  });

  const dbInfo = databases.find((d) => d.file === settings.database);
  const dbName = dbInfo?.type === "success" ? dbInfo.title || dbInfo.filename : null;
  const analyzed = data ? Object.values(data.games).filter((g) => g.analyzedAt).length : 0;
  const runLabel =
    runner.scope === "new"
      ? "Analyze new games"
      : runner.scope === "recent"
        ? `Analyze ${settings.gameCount} recent games`
        : `Re-analyze ${settings.gameCount} games`;

  return (
    <Stack h="100%" gap={0}>
      <Group justify="space-between" px="lg" pt="sm" pb="xs" wrap="nowrap">
        <Stack gap={0}>
          <Title order={2}>Trainer</Title>
          <Text size="sm" c="dimmed">
            {runner.ready
              ? `${settings.player.trim()} · ${dbName ?? "database"} · ${analyzed} games analyzed`
              : "Not set up yet"}
          </Text>
        </Stack>
        <Group gap="xs" wrap="nowrap">
          <SegmentedControl
            size="xs"
            value={side}
            onChange={(v) => setSide(v as typeof side)}
            data={[
              { value: "all", label: "All" },
              { value: "white", label: "White" },
              { value: "black", label: "Black" },
            ]}
          />
          <Button
            variant="default"
            leftSection={<IconSettings size="1rem" />}
            onClick={() => setSettingsOpen(true)}
          >
            Settings
          </Button>
          {runner.running ? (
            <Button
              color="red"
              variant="light"
              leftSection={<IconPlayerStop size="1rem" />}
              onClick={runner.stop}
            >
              Stop
            </Button>
          ) : (
            <Button
              leftSection={<IconPlayerPlay size="1rem" />}
              onClick={() => (runner.ready ? runner.run("full") : setSettingsOpen(true))}
            >
              {runLabel}
            </Button>
          )}
        </Group>
      </Group>

      {runner.running && (
        <Stack gap={2} px="lg" pb="xs">
          <Progress
            value={
              runner.progress.total ? (runner.progress.done / runner.progress.total) * 100 : 100
            }
            striped={!runner.progress.total}
            animated
            size="sm"
          />
          <Text size="xs" c="dimmed">
            {runner.progress.total
              ? `Game ${Math.min(runner.progress.done + 1, runner.progress.total)} of ${runner.progress.total}: ${runner.progress.label}`
              : `${runner.progress.label || "Starting"}…`}
          </Text>
        </Stack>
      )}

      {data === null ? (
        <Center flex={1}>
          <Loader />
        </Center>
      ) : (
        <Tabs
          value={view}
          onChange={(v) => v && setView(v)}
          flex={1}
          style={{ display: "flex", flexDirection: "column", overflow: "hidden" }}
          px="md"
          pb="md"
        >
          <Tabs.List>
            <Tabs.Tab value="mistakes">Mistakes</Tabs.Tab>
            <Tabs.Tab value="practice">Practice</Tabs.Tab>
            <Tabs.Tab value="repertoire">Repertoire</Tabs.Tab>
            <Tabs.Tab value="replies">Opening replies</Tabs.Tab>
          </Tabs.List>
          <ScrollArea flex={1} pt="md">
            <Stack maw={1100}>
              <Tabs.Panel value="mistakes">
                <MistakesPanel />
              </Tabs.Panel>
              <Tabs.Panel value="practice">
                <PracticePanel />
              </Tabs.Panel>
              <Tabs.Panel value="repertoire">
                <RepertoirePanel
                  onCheck={() => runner.run("repertoire")}
                  checking={runner.running !== null}
                />
              </Tabs.Panel>
              <Tabs.Panel value="replies">
                <OpponentRepliesPanel />
              </Tabs.Panel>
            </Stack>
          </ScrollArea>
        </Tabs>
      )}

      <TrainerSettingsDrawer
        opened={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        localEngines={runner.localEngines}
        engineId={runner.engine?.id ?? null}
        account={runner.account}
      />
    </Stack>
  );
}
