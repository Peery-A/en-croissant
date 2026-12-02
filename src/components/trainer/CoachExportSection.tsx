import { Button, Checkbox, Group, Select, Stack, Text, TextInput } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { open } from "@tauri-apps/plugin-dialog";
import { useAtom, useAtomValue, useStore } from "jotai";
import { useState } from "react";
import useSWR from "swr";
import { sessionsAtom } from "@/state/atoms";
import {
  accountsForPlayer,
  coachSettingsAtom,
  defaultCoachFolder,
  exportCoachSnapshot,
  playerNames,
} from "@/utils/coach/export";
import { trainerDataAtom } from "@/utils/trainer/store";

/** Writes the coach snapshot and reports the result. Returns false on failure. */
export function useCoachExport() {
  const store = useStore();
  const sessions = useAtomValue(sessionsAtom);
  const settings = useAtomValue(coachSettingsAtom);
  const [exporting, setExporting] = useState(false);

  async function runExport({ quiet = false } = {}): Promise<boolean> {
    setExporting(true);
    try {
      const res = await exportCoachSnapshot(sessions, settings, store.get(trainerDataAtom));
      const missing = res.missingAccounts.length
        ? ` No database for ${res.missingAccounts.join(", ")}; download games under Accounts.`
        : "";
      if (!quiet || missing) {
        notifications.show({
          color: missing ? "yellow" : "green",
          title: "Coach snapshot written",
          message: `${res.games} games, ${res.analyzedGames} analyzed. Saved to ${res.folder}.${missing}`,
        });
      }
      return true;
    } catch (e) {
      notifications.show({ color: "red", title: "Coach snapshot failed", message: String(e) });
      return false;
    } finally {
      setExporting(false);
    }
  }

  return { runExport, exporting, ready: !!settings.player.trim() };
}

export default function CoachExportSection() {
  const [settings, setSettings] = useAtom(coachSettingsAtom);
  const sessions = useAtomValue(sessionsAtom);
  const { data: defaultFolder } = useSWR("coach-default-folder", () => defaultCoachFolder());
  const { runExport, exporting, ready } = useCoachExport();
  const accounts = settings.player ? accountsForPlayer(sessions, settings.player) : [];

  async function pickFolder() {
    const dir = await open({ directory: true, defaultPath: settings.folder ?? defaultFolder });
    if (typeof dir === "string") setSettings({ ...settings, folder: dir });
  }

  return (
    <Stack>
      <Text size="xs" c="dimmed">
        Writes coach-snapshot.json and coach-summary.md with your results, ratings, openings,
        mistakes, drills and repertoire. Connect the folder in the Claude app so Claude can read it.
      </Text>
      <Select
        label="Player"
        description="Only accounts under this player in Accounts are exported."
        placeholder="Pick your player"
        data={playerNames(sessions)}
        value={settings.player || null}
        onChange={(v) => setSettings({ ...settings, player: v ?? "" })}
      />
      {accounts.length > 0 && (
        <Text size="xs" c="dimmed">
          Accounts:{" "}
          {accounts
            .map((a) => `${a.username} (${a.site === "lichess" ? "Lichess" : "Chess.com"})`)
            .join(", ")}
        </Text>
      )}
      <Group align="flex-end" wrap="nowrap">
        <TextInput
          label="Folder"
          value={settings.folder ?? defaultFolder ?? ""}
          readOnly
          style={{ flex: 1 }}
        />
        <Button variant="default" onClick={pickFolder}>
          Change
        </Button>
      </Group>
      {settings.folder && (
        <Button
          variant="subtle"
          size="xs"
          onClick={() => setSettings({ ...settings, folder: null })}
          style={{ alignSelf: "flex-start" }}
        >
          Use the default folder
        </Button>
      )}
      <Checkbox
        label="Update the snapshot after each Analyze run"
        checked={settings.autoExport}
        onChange={(e) => setSettings({ ...settings, autoExport: e.currentTarget.checked })}
      />
      <Button onClick={() => runExport()} loading={exporting} disabled={!ready}>
        Export now
      </Button>
    </Stack>
  );
}
