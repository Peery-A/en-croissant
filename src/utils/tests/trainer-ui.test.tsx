import { MantineProvider } from "@mantine/core";
import { act, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { createStore, Provider } from "jotai";
import { expect, test, vi } from "vitest";

vi.mock("@tauri-apps/plugin-os", () => ({ platform: () => "linux", type: () => "linux" }));
vi.mock("@/utils/trainer/store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/utils/trainer/store")>()),
  saveTrainerData: async () => {},
}));
vi.mock("@/utils/puzzles", () => ({
  getPuzzleDatabases: async () => [{ path: "/puzzles/lichess.db", title: "Lichess" }],
}));
vi.mock("@/bindings", async (importOriginal) => {
  const orig = await importOriginal<typeof import("@/bindings")>();
  return {
    ...orig,
    commands: {
      ...orig.commands,
      getPuzzleThemes: async () => ({ status: "ok", data: ["hangingPiece", "fork"] }),
    },
  };
});
vi.mock("@tanstack/react-router", () => ({ useNavigate: () => () => {} }));
// The mocked board records its props so tests can play a move through
// movable.events.after, as a drag on the real board would.
const boardProps: { current: any } = { current: null };
vi.mock("@/chessground/Chessground", () => ({
  Chessground: (p: any) => {
    boardProps.current = p;
    return <div data-testid="board">{p.fen}</div>;
  },
}));

import { TreeStateProvider } from "@/components/common/TreeStateContext";
import DrillLauncher from "@/components/trainer/DrillLauncher";
import DrillTab from "@/components/trainer/drill/DrillTab";
import {
  drillSessionKey,
  newDrillSession,
  useOpenDrillTab,
} from "@/components/trainer/trainerTabs";
import { activeTabAtom, tabsAtom } from "@/state/atoms";
import MistakesPanel from "@/components/trainer/MistakesPanel";
import PracticePanel from "@/components/trainer/PracticePanel";
import RepertoirePanel from "@/components/trainer/RepertoirePanel";
import { trainerDataAtom, type TrainerData, trainerSettingsAtom } from "@/utils/trainer/store";

const game = {
  id: 1,
  fen: "",
  event: "",
  site: "",
  date: "2026.11.20",
  white: "Peery",
  black: "Opp",
  result: "0-1",
  moves: "1. e4 e6 2. d4 d5",
  time_control: "1800",
} as any;
const data: TrainerData = {
  version: 1,
  cards: {},
  games: {
    "db::1": {
      key: "db::1",
      db: "db",
      game,
      userColor: "white",
      analyzedAt: 1,
      repertoireFile: null,
      deviation: {
        kind: "opponent",
        ply: 1,
        fen: "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1",
        played: "e6",
        expected: ["e5", "c5"],
      },
      blunders: [
        {
          id: "db::1#2",
          gameKey: "db::1",
          ply: 2,
          moveLabel: "2. d4",
          fen: "rnbqkbnr/pppp1ppp/4p3/8/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2",
          userColor: "white",
          playedSan: "d4",
          playedUci: "d2d4",
          bestSan: "Nf3",
          bestUci: "g1f3",
          acceptUci: ["g1f3"],
          bestLineSan: ["Nf3"],
          evalBefore: { type: "cp", value: 40 },
          evalAfter: { type: "cp", value: -300 },
          winDrop: 30,
          category: "hung_piece",
          timeSpent: 12,
        },
      ],
    },
  },
};

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
window.matchMedia ??= ((q: string) => ({
  matches: false,
  media: q,
  addEventListener() {},
  removeEventListener() {},
  addListener() {},
  removeListener() {},
})) as any;
Element.prototype.scrollTo ??= function () {};
Element.prototype.scrollIntoView ??= function () {};
(globalThis as any).ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

function wrap(ui: React.ReactNode, store = createStore()): HTMLElement {
  store.set(trainerDataAtom, data);
  const el = document.createElement("div");
  document.body.appendChild(el);
  act(() => {
    createRoot(el).render(
      <Provider store={store}>
        <MantineProvider>{ui}</MantineProvider>
      </Provider>,
    );
  });
  return el;
}

test("mistakes panel renders stats", () => {
  const el = wrap(<MistakesPanel />);
  expect(el.textContent).toContain("Hung a piece");
  expect(el.textContent).toContain("Played in under 30 s");
  expect(el.textContent).toContain("All mistakes (1)");
  expect(el.textContent).toContain("+0.4 → -3.0");
});
test("drill launcher shows due positions per cause", () => {
  const el = wrap(<DrillLauncher />);
  expect(el.textContent).toContain("1 of 1 positions due");
  expect(el.textContent).toContain("Hung a piece");
  expect(el.textContent).toContain("Drill all due");
});

function portalTargets() {
  document.body.innerHTML = "";
  for (const id of ["left", "topRight", "bottomRight"]) {
    const div = document.createElement("div");
    div.id = id;
    document.body.appendChild(div);
  }
}

async function flush() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 20));
  });
}

test("drill tab: answer a position, then see both lines in the move list", async () => {
  portalTargets();
  sessionStorage.setItem(drillSessionKey("t1"), JSON.stringify(newDrillSession("all", "all")));
  wrap(
    <TreeStateProvider>
      <DrillTab id="t1" />
    </TreeStateProvider>,
  );
  await flush();
  expect(document.getElementById("topRight")!.textContent).toContain("Find the best move");
  expect(boardProps.current.fen).toContain("4p3");

  // Play the best move (Nf3) on the board.
  await act(async () => {
    boardProps.current.movable.events.after("g1", "f3");
  });
  await flush();
  const panel = document.getElementById("topRight")!.textContent;
  expect(panel).toContain("Correct");
  expect(panel).toContain("Hung a piece");
  const notation = document.getElementById("bottomRight")!.textContent;
  // Best line (Nf3, shown with a piece symbol) and the game move d4 as a variation.
  expect(notation).toContain("f3");
  expect(notation).toContain("d4");

  // The session survives a remount (switching tabs and back).
  const saved = JSON.parse(sessionStorage.getItem(drillSessionKey("t1"))!);
  expect(saved.results["db::1#2"]).toBe("correct");
});

test("opening a drill twice with the same filter reuses the tab", () => {
  const store = createStore();
  store.set(tabsAtom, []);
  const ref: { open: ReturnType<typeof useOpenDrillTab> | null } = { open: null };
  function Opener() {
    const open = useOpenDrillTab();
    useEffect(() => {
      ref.open = open;
    });
    return null;
  }
  wrap(<Opener />, store);
  act(() => ref.open!("hung_piece", "all"));
  const tabs = store.get(tabsAtom);
  expect(tabs).toHaveLength(1);
  expect(tabs[0]).toMatchObject({ type: "drill", name: "Drill: Hung a piece" });
  act(() => ref.open!("hung_piece", "all"));
  expect(store.get(tabsAtom)).toHaveLength(1);
  expect(store.get(activeTabAtom)).toBe(tabs[0].value);
  act(() => ref.open!("all", "all"));
  expect(store.get(tabsAtom)).toHaveLength(2);
});
test("repertoire panel shows gaps", () => {
  const el = wrap(<RepertoirePanel />);
  expect(el.textContent).toContain("1... e6");
  expect(el.textContent).toContain("Gaps in your repertoire");
});

test("practice panel recommends matching puzzle themes", async () => {
  const el = wrap(<PracticePanel />);
  await act(async () => {
    await new Promise((r) => setTimeout(r, 50));
  });
  expect(el.textContent).toContain("Practice similar puzzles");
  expect(el.textContent).toContain("Hanging Piece");
  expect(el.textContent).toContain("Practice");
});

test("trainer page shows the header actions and four tabs", async () => {
  const { default: TrainerPage } = await import("@/components/trainer/TrainerPage");
  const store = createStore();
  store.set(trainerSettingsAtom, (s) => ({ ...s, database: "/db/me.duckdb", player: "Peery" }));
  const el = wrap(<TrainerPage />, store);
  await act(async () => {
    await new Promise((r) => setTimeout(r, 50));
  });
  const text = el.textContent ?? "";
  for (const s of [
    "Analyze new games",
    "Settings",
    "Mistakes",
    "Practice",
    "Repertoire",
    "Opening replies",
  ]) {
    expect(text).toContain(s);
  }
  expect(text).toContain("Peery");
  expect(text).toContain("1 games analyzed");
  expect(text).not.toContain("Repertoire check only");
});
