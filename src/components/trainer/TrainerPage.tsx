import { Center, Loader, ScrollArea, Stack, Tabs, Text, Title } from "@mantine/core";
import { IconBook2, IconChartBar, IconPlayerPlay, IconTarget } from "@tabler/icons-react";
import { useState } from "react";
import AnalyzePanel from "./AnalyzePanel";
import DrillPanel from "./DrillPanel";
import MistakesPanel from "./MistakesPanel";
import RepertoirePanel from "./RepertoirePanel";
import { useTrainerData } from "./useTrainerData";

export default function TrainerPage() {
  const { data } = useTrainerData();
  const [tab, setTab] = useState<string | null>("analyze");

  return (
    <Stack h="100%" gap={0}>
      <Stack gap={0} py="sm" px="lg">
        <Title>Trainer</Title>
        <Text c="dimmed" size="sm">
          Find the mistakes you repeat, drill them, and check your games against your repertoire.
        </Text>
      </Stack>
      {data === null ? (
        <Center flex={1}>
          <Loader />
        </Center>
      ) : (
        <Tabs
          value={tab}
          onChange={setTab}
          flex={1}
          style={{ display: "flex", flexDirection: "column", overflow: "hidden" }}
          px="md"
          pb="md"
        >
          <Tabs.List>
            <Tabs.Tab value="analyze" leftSection={<IconPlayerPlay size="1rem" />}>
              Analyze games
            </Tabs.Tab>
            <Tabs.Tab value="mistakes" leftSection={<IconChartBar size="1rem" />}>
              Mistakes
            </Tabs.Tab>
            <Tabs.Tab value="drill" leftSection={<IconTarget size="1rem" />}>
              Drill
            </Tabs.Tab>
            <Tabs.Tab value="repertoire" leftSection={<IconBook2 size="1rem" />}>
              Repertoire check
            </Tabs.Tab>
          </Tabs.List>
          <ScrollArea flex={1} pt="md">
            <Tabs.Panel value="analyze">
              <AnalyzePanel onDone={() => setTab("mistakes")} />
            </Tabs.Panel>
            <Tabs.Panel value="mistakes">
              <MistakesPanel onDrill={() => setTab("drill")} />
            </Tabs.Panel>
            <Tabs.Panel value="drill" h="100%">
              {tab === "drill" && <DrillPanel />}
            </Tabs.Panel>
            <Tabs.Panel value="repertoire">
              <RepertoirePanel />
            </Tabs.Panel>
          </ScrollArea>
        </Tabs>
      )}
    </Stack>
  );
}
