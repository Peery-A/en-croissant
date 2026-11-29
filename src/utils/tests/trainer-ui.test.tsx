import { MantineProvider } from "@mantine/core";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { createStore, Provider } from "jotai";
import { expect, test, vi } from "vitest";

vi.mock("@tanstack/react-router", () => ({ useNavigate: () => () => {} }));
vi.mock("@/chessground/Chessground", () => ({
  Chessground: (p: any) => <div data-testid="board">{p.fen}</div>,
}));

import DrillPanel from "@/components/trainer/DrillPanel";
import MistakesPanel from "@/components/trainer/MistakesPanel";
import RepertoirePanel from "@/components/trainer/RepertoirePanel";
import { trainerDataAtom, type TrainerData } from "@/utils/trainer/store";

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
(globalThis as any).ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

function wrap(ui: React.ReactNode): HTMLElement {
  const store = createStore();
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
  const el = wrap(<MistakesPanel onDrill={() => {}} />);
  expect(el.textContent).toContain("Hung a piece");
  expect(el.textContent).toContain("were played in under 30 seconds");
  expect(el.textContent).toContain("+0.4 → -3.0");
});
test("drill panel shows the position", () => {
  const el = wrap(<DrillPanel />);
  expect(el.textContent).toContain("4p3");
  expect(el.textContent).toContain("Find the best move");
});
test("repertoire panel shows gaps", () => {
  const el = wrap(<RepertoirePanel />);
  expect(el.textContent).toContain("1... e6");
  expect(el.textContent).toContain("Gaps in your repertoire");
});
