import {
  Autocomplete,
  Checkbox,
  Divider,
  Drawer,
  NumberInput,
  Select,
  Stack,
  Text,
} from "@mantine/core";
import { useAtom, useAtomValue } from "jotai";
import useSWR from "swr";
import { sessionsAtom } from "@/state/atoms";
import { getDatabases } from "@/utils/db";
import type { LocalEngine } from "@/utils/engines";
import type { Session } from "@/utils/session";
import { listRepertoireFiles } from "@/utils/trainer/runner";
import { trainerSettingsAtom } from "@/utils/trainer/store";
import type { LinkedAccount } from "@/utils/trainer/sync";
import CoachExportSection from "./CoachExportSection";

export function sessionNames(sessions: Session[]): string[] {
  const names = sessions.flatMap((s) => [s.chessCom?.username, s.lichess?.username, s.player]);
  return Array.from(new Set(names.filter((n): n is string => !!n)));
}

const THRESHOLDS = [
  { value: "20", label: "Blunders only (20%+ win chance lost)" },
  { value: "15", label: "Blunders and serious mistakes (15%+)" },
  { value: "10", label: "All mistakes (10%+)" },
];

const SCOPES = [
  { value: "new", label: "New games since the last run" },
  { value: "recent", label: "Most recent games" },
  { value: "reanalyze", label: "Most recent games, re-analyze all" },
];

function SectionTitle({ children }: { children: string }) {
  return (
    <Divider
      labelPosition="left"
      label={
        <Text size="sm" fw={600} c="var(--mantine-color-text)">
          {children}
        </Text>
      }
    />
  );
}

export default function TrainerSettingsDrawer({
  opened,
  onClose,
  localEngines,
  engineId,
  account,
}: {
  opened: boolean;
  onClose: () => void;
  localEngines: LocalEngine[];
  engineId: string | null;
  account: LinkedAccount | null;
}) {
  const [settings, setSettings] = useAtom(trainerSettingsAtom);
  const sessions = useAtomValue(sessionsAtom);
  const { data: databases = [] } = useSWR("databases", () => getDatabases());
  const { data: repertoires = [] } = useSWR(opened ? "trainer-repertoires" : null, () =>
    listRepertoireFiles(),
  );
  const dbOptions = databases
    .filter((db) => db.type === "success")
    .map((db) => ({ value: db.file, label: db.type === "success" ? db.title || db.filename : "" }));
  const repOptions = repertoires.map((f) => ({ value: f.path, label: f.name }));
  const scope = settings.scope ?? "new";

  return (
    <Drawer opened={opened} onClose={onClose} position="right" title="Trainer settings">
      <Stack>
        <SectionTitle>Your games</SectionTitle>
        <Select
          label="Database"
          description="Import games under Accounts (Lichess or Chess.com) to create one."
          placeholder="Your games database"
          data={dbOptions}
          value={settings.database}
          onChange={(v) => setSettings({ ...settings, database: v })}
          searchable
        />
        <Autocomplete
          label="Your username"
          placeholder="As it appears in the games"
          data={sessionNames(sessions)}
          value={settings.player}
          onChange={(v) => setSettings({ ...settings, player: v })}
        />
        {account && (
          <Checkbox
            label={`Download new games from ${account.type === "lichess" ? "Lichess" : "Chess.com"} before each run`}
            checked={settings.syncFirst ?? true}
            onChange={(e) => setSettings({ ...settings, syncFirst: e.currentTarget.checked })}
          />
        )}

        <SectionTitle>Analysis</SectionTitle>
        <Select
          label="Games to analyze"
          data={SCOPES}
          value={scope}
          onChange={(v) => v && setSettings({ ...settings, scope: v as typeof scope })}
          allowDeselect={false}
        />
        <NumberInput
          label={scope === "new" ? "Games on the first run" : "Number of games"}
          min={1}
          max={500}
          value={settings.gameCount}
          onChange={(v) => setSettings({ ...settings, gameCount: Number(v) || 20 })}
        />
        <Select
          label="What counts as a mistake"
          data={THRESHOLDS}
          value={String(settings.threshold)}
          onChange={(v) => v && setSettings({ ...settings, threshold: Number(v) })}
          allowDeselect={false}
        />
        <Select
          label="Engine"
          data={localEngines.map((e) => ({ value: e.id, label: e.name }))}
          value={engineId}
          onChange={(v) => v && setSettings({ ...settings, engine: v })}
          allowDeselect={false}
        />
        <NumberInput
          label="Time per move (ms)"
          description="300 ms analyzes a 40-move game in about 25 seconds."
          min={50}
          step={100}
          value={settings.goMode.c}
          onChange={(v) => setSettings({ ...settings, goMode: { t: "Time", c: Number(v) || 300 } })}
        />

        <SectionTitle>Repertoire</SectionTitle>
        <Select
          label="White repertoire"
          placeholder="None"
          data={repOptions}
          value={settings.whiteRepertoire}
          onChange={(v) => setSettings({ ...settings, whiteRepertoire: v })}
          clearable
        />
        <Select
          label="Black repertoire"
          placeholder="None"
          data={repOptions}
          value={settings.blackRepertoire}
          onChange={(v) => setSettings({ ...settings, blackRepertoire: v })}
          clearable
        />
        {repOptions.length === 0 && (
          <Text size="xs" c="dimmed">
            No repertoire files found. Create one under Files with the type "Repertoire".
          </Text>
        )}

        <SectionTitle>Claude coach export</SectionTitle>
        <CoachExportSection />
      </Stack>
    </Drawer>
  );
}
