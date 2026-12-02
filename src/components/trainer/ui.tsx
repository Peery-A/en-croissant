import { Group, Paper, SimpleGrid, Stack, Text } from "@mantine/core";
import { atom } from "jotai";
import type { ReactNode } from "react";

/** Whether the trainer settings drawer is open; panels open it from empty states. */
export const trainerSettingsOpenAtom = atom(false);

/** A bordered block with a title row (title, optional subtitle, optional actions). */
export function Section({
  title,
  subtitle,
  actions,
  children,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Paper withBorder p="md">
      <Group justify="space-between" align="flex-start" mb="sm" wrap="nowrap">
        <Stack gap={0}>
          <Text fw={600}>{title}</Text>
          {subtitle && (
            <Text size="sm" c="dimmed">
              {subtitle}
            </Text>
          )}
        </Stack>
        {actions && <Group gap="xs">{actions}</Group>}
      </Group>
      {children}
    </Paper>
  );
}

/** One bordered strip of numbers, instead of a card per number. */
export function StatStrip({
  stats,
}: {
  stats: { label: string; value: ReactNode; color?: string }[];
}) {
  return (
    <Paper withBorder px="md" py="sm">
      <SimpleGrid cols={{ base: 2, sm: stats.length }}>
        {stats.map((s) => (
          <Stack gap={0} key={s.label}>
            <Text size="xl" fw={700} c={s.color}>
              {s.value}
            </Text>
            <Text size="xs" c="dimmed">
              {s.label}
            </Text>
          </Stack>
        ))}
      </SimpleGrid>
    </Paper>
  );
}

/** Centered message for a tab with nothing to show yet. */
export function EmptyState({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <Paper withBorder p="xl">
      <Stack align="center" gap="sm">
        <Text c="dimmed" ta="center" maw={480}>
          {children}
        </Text>
        {action}
      </Stack>
    </Paper>
  );
}
