import { useNavigate } from "@tanstack/react-router";
import { useAtom, useSetAtom } from "jotai";
import { activeTabAtom, tabsAtom } from "@/state/atoms";
import { createDebouncedSessionStorage } from "@/state/store/debouncedStorage";
import { createTab, genID, type Tab } from "@/utils/tabs";
import { CATEGORY_INFO } from "@/utils/trainer/classify";
import type { TrainerGame } from "@/utils/trainer/store";

export type DrillSide = "all" | "white" | "black";

/** Per-tab drill state, kept in sessionStorage under `${tabId}-drill`. */
export interface DrillSession {
    category: string;
    side: DrillSide;
    /** Mistake ids for this session; null until built from the trainer data. */
    queue: string[] | null;
    index: number;
    results: Record<string, "correct" | "incorrect">;
    /** The move the player tried, per mistake (null when they asked for the answer). */
    attempts: Record<string, string | null>;
    /** Include mistakes that are not due yet. */
    includeNotDue: boolean;
}

export function drillSessionKey(tabId: string): string {
    return `${tabId}-drill`;
}

export function newDrillSession(category: string, side: DrillSide): DrillSession {
    return {
        category,
        side,
        queue: null,
        index: 0,
        results: {},
        attempts: {},
        includeNotDue: false,
    };
}

export function drillTabName(category: string): string {
    if (category === "all") return "Drill: all mistakes";
    const info = CATEGORY_INFO[category as keyof typeof CATEGORY_INFO];
    return `Drill: ${info?.label ?? category}`;
}

function readDrillSession(tabId: string): DrillSession | null {
    try {
        const raw = sessionStorage.getItem(drillSessionKey(tabId));
        return raw ? (JSON.parse(raw) as DrillSession) : null;
    } catch {
        return null;
    }
}

function addTab(setTabs: (fn: (prev: Tab[]) => Tab[]) => void, tab: Tab) {
    setTabs((prev) =>
        prev.length === 0 || (prev.length === 1 && prev[0].type === "new") ? [tab] : [...prev, tab],
    );
}

/**
 * Opens a drill tab on the board page. An open drill tab with the same filter
 * is brought to the front instead of starting a second one.
 */
export function useOpenDrillTab() {
    const navigate = useNavigate();
    const [tabs, setTabs] = useAtom(tabsAtom);
    const setActiveTab = useSetAtom(activeTabAtom);

    return (category: string, side: DrillSide = "all") => {
        const existing = tabs.find((t) => {
            if (t.type !== "drill") return false;
            const s = readDrillSession(t.value);
            return s?.category === category && s.side === side;
        });
        if (existing) {
            setActiveTab(existing.value);
        } else {
            const id = genID();
            sessionStorage.setItem(
                drillSessionKey(id),
                JSON.stringify(newDrillSession(category, side)),
            );
            addTab(setTabs, {
                name: drillTabName(category),
                value: id,
                type: "drill",
                gameOrigin: { kind: "none" },
            });
            setActiveTab(id);
        }
        navigate({ to: "/" });
    };
}

/**
 * Opens a trainer game for review at a given ply. If the game is already open
 * in an analysis tab, that tab is reused and moved to the ply.
 */
export function useOpenGameTab() {
    const navigate = useNavigate();
    const [tabs, setTabs] = useAtom(tabsAtom);
    const setActiveTab = useSetAtom(activeTabAtom);

    return async (g: TrainerGame, ply?: number) => {
        const position = ply !== undefined ? Array<number>(ply).fill(0) : undefined;
        const existing = tabs.find(
            (t) =>
                t.type === "analysis" &&
                t.gameOrigin.kind === "database" &&
                t.gameOrigin.database === g.db &&
                t.gameOrigin.gameId === g.game.id,
        );

        if (existing) {
            if (position) {
                // The tab is not mounted; move its stored position before it loads.
                const storage = createDebouncedSessionStorage<{ position: number[] }>();
                const item = storage.getItem(existing.value);
                if (item && !(item instanceof Promise)) {
                    storage.setItem(existing.value, {
                        ...item,
                        state: { ...item.state, position },
                    });
                }
            }
            setActiveTab(existing.value);
        } else {
            await createTab({
                tab: { name: `${g.game.white} - ${g.game.black}`, type: "analysis" },
                setTabs,
                setActiveTab,
                pgn: g.game.moves,
                headers: g.game,
                gameOrigin: { kind: "database", database: g.db, gameId: g.game.id },
                position,
            });
        }
        navigate({ to: "/" });
    };
}
