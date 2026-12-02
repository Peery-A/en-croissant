import { Stack } from "@mantine/core";
import { useAtomValue } from "jotai";
import { useMemo } from "react";
import { trainerSideAtom } from "@/utils/trainer/store";
import DrillLauncher from "./DrillLauncher";
import PracticePuzzles from "./PracticePuzzles";
import { useTrainerData } from "./useTrainerData";

/** Drills of your own mistakes, then Lichess puzzles on the same themes. */
export default function PracticePanel() {
  const { data } = useTrainerData();
  const side = useAtomValue(trainerSideAtom);
  const blunders = useMemo(
    () =>
      Object.values(data?.games ?? {})
        .filter((g) => g.analyzedAt && (side === "all" || g.userColor === side))
        .flatMap((g) => g.blunders ?? []),
    [data, side],
  );
  return (
    <Stack>
      <DrillLauncher />
      {blunders.length > 0 && <PracticePuzzles blunders={blunders} />}
    </Stack>
  );
}
