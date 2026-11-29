import { useAtom } from "jotai";
import { useCallback, useEffect } from "react";
import {
    loadTrainerData,
    saveTrainerData,
    type TrainerData,
    trainerDataAtom,
} from "@/utils/trainer/store";

/** Loads trainer.json once and returns the data plus an updater that persists changes. */
export function useTrainerData() {
    const [data, setData] = useAtom(trainerDataAtom);

    useEffect(() => {
        if (data === null) {
            loadTrainerData().then(setData);
        }
    }, [data, setData]);

    const update = useCallback(
        (fn: (prev: TrainerData) => TrainerData) => {
            setData((prev) => {
                if (!prev) return prev;
                const next = fn(prev);
                saveTrainerData(next).catch((e) => console.error("Failed to save trainer data", e));
                return next;
            });
        },
        [setData],
    );

    return { data, update };
}
