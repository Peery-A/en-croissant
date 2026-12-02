import { MantineProvider } from "@mantine/core";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { createStore, Provider } from "jotai";
import { SWRConfig } from "swr";
import { expect, test, vi } from "vitest";

vi.mock("@tauri-apps/plugin-os", () => ({ platform: () => "linux", type: () => "linux" }));
vi.mock("@tanstack/react-router", () => ({ useNavigate: () => () => {} }));
// Stand-in for the Rust PGN lexer: plain movetext only.
vi.mock("@/bindings", async (importOriginal) => {
  const orig = await importOriginal<typeof import("@/bindings")>();
  return {
    ...orig,
    commands: {
      ...orig.commands,
      lexPgn: async (pgn: string) => ({
        status: "ok",
        data: pgn
          .split(/\s+/)
          .filter((t) => t && !/^\d+\./.test(t))
          .map((value) => ({ type: "San", value })),
      }),
    },
  };
});

const g = (id: number, white: string, black: string, result: string, moves: string) =>
  ({
    id,
    fen: "",
    event: "",
    site: "",
    date: `2026.11.${10 + id}`,
    white,
    black,
    result,
    moves,
  }) as any;

vi.mock("@/utils/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/utils/db")>()),
  getDatabases: async () => [{ type: "success", file: "/db/me.db3", title: "My games" }],
  query_games: async () => ({
    count: null,
    data: [
      g(1, "Peery", "A", "1-0", "1. e4 c5 2. Nf3 d6"),
      g(2, "Peery", "B", "0-1", "1. e4 c5 2. Nf3 Nc6"),
      g(3, "Peery", "C", "0-1", "1. e4 c5 2. Nf3 Nc6"),
      g(4, "Peery", "D", "1-0", "1. e4 e5 2. Nf3 Nc6"),
      g(5, "E", "Peery", "0-1", "1. d4 Nf6"),
    ],
  }),
}));

import OpponentRepliesPanel, {
  repliesSettingsAtom,
} from "@/components/trainer/OpponentRepliesPanel";
import {
  activeTabAtom,
  currentLocalOptionsAtom,
  storedReferenceDbAtom,
  tabFamily,
  tabsAtom,
} from "@/state/atoms";
import { trainerSettingsAtom, trainerSideAtom } from "@/utils/trainer/store";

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

test("ranks opponent replies and opens one in the explorer", async () => {
  const store = createStore();
  store.set(trainerSettingsAtom, (s) => ({ ...s, database: "/db/me.db3", player: "Peery" }));
  store.set(trainerSideAtom, "white");
  store.set(repliesSettingsAtom, (o) => ({ ...o, view: "list" }));
  const el = document.createElement("div");
  document.body.appendChild(el);
  await act(async () => {
    createRoot(el).render(
      <Provider store={store}>
        <SWRConfig value={{ provider: () => new Map() }}>
          <MantineProvider>
            <OpponentRepliesPanel />
          </MantineProvider>
        </SWRConfig>
      </Provider>,
    );
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 50));
  });

  const rows = Array.from(el.querySelectorAll("tbody tr")).map((tr) =>
    Array.from(tr.querySelectorAll("td")).map((td) => td.textContent),
  );
  // Default minimum is 2 games: c5 (3), Nc6 after Sicilian (2). e5 and the Black game drop out.
  expect(rows.map((r) => r[2])).toEqual(["1... c5", "2... Nc6"]);
  expect(rows[0][3]).toContain("3");
  expect(rows[0][3]).toContain("75% of 4");
  expect(rows[1][1]).toBe("1. e4 c5 2. Nf3");
  expect(rows[1][4]).toBe("0%");

  const button = el.querySelectorAll("tbody tr")[1].querySelector("button")!;
  await act(async () => {
    button.click();
    await new Promise((r) => setTimeout(r, 20));
  });
  const tabs = store.get(tabsAtom);
  const tab = tabs[tabs.length - 1];
  expect(tab.name).toBe("2... Nc6");
  expect(store.get(activeTabAtom)).toBe(tab.value);
  expect(store.get(tabFamily(tab.value))).toBe("database");
  expect(store.get(currentLocalOptionsAtom).player1).toBe("Peery");
  expect(store.get(storedReferenceDbAtom)).toBe("/db/me.db3");
  const saved = JSON.parse(sessionStorage.getItem(tab.value)!);
  expect(saved.state.position).toEqual([0, 0, 0, 0]);
});

async function renderPanel(store: ReturnType<typeof createStore>) {
  const el = document.createElement("div");
  document.body.appendChild(el);
  await act(async () => {
    createRoot(el).render(
      <Provider store={store}>
        <SWRConfig value={{ provider: () => new Map() }}>
          <MantineProvider>
            <OpponentRepliesPanel />
          </MantineProvider>
        </SWRConfig>
      </Provider>,
    );
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 50));
  });
  return el;
}

const cells = (el: HTMLElement) =>
  Array.from(el.querySelectorAll("tbody tr")).map((tr) =>
    Array.from(tr.querySelectorAll("td")).map((td) => td.textContent),
  );

test("explorer steps through positions and shows the replies faced", async () => {
  sessionStorage.clear();
  const store = createStore();
  store.set(trainerSettingsAtom, (s) => ({ ...s, database: "/db/me.db3", player: "Peery" }));
  store.set(trainerSideAtom, "white");
  store.set(repliesSettingsAtom, (o) => ({ ...o, view: "explorer" }));
  const el = await renderPanel(store);

  // Start: your moves as White.
  expect(el.textContent).toContain("You to move");
  expect(cells(el).map((r) => r[0])).toEqual(["1. e4"]);
  expect(cells(el)[0][1]).toContain("4");

  // Step into 1. e4: the opponent's replies, most common first.
  await act(async () => {
    (el.querySelector("tbody tr") as HTMLElement).click();
  });
  expect(el.textContent).toContain("Opponent to move");
  expect(cells(el).map((r) => r[0])).toEqual(["1... c5", "1... e5"]);
  expect(cells(el)[0][1]).toContain("75%");

  // Into 1... c5 2. Nf3: replies d6 (1) and Nc6 (2).
  await act(async () => {
    (el.querySelector("tbody tr") as HTMLElement).click();
  });
  await act(async () => {
    (el.querySelector("tbody tr") as HTMLElement).click();
  });
  expect(cells(el).map((r) => r[0])).toEqual(["2... Nc6", "2... d6"]);

  // The move list steps back.
  const crumb = Array.from(el.querySelectorAll("button")).find((b) => b.textContent === "1. e4")!;
  await act(async () => {
    crumb.click();
  });
  expect(cells(el).map((r) => r[0])).toEqual(["1... c5", "1... e5"]);

  // As Black: 1. d4 faced once.
  store.set(trainerSideAtom, "black");
  await act(async () => {
    await new Promise((r) => setTimeout(r, 10));
  });
  expect(cells(el).map((r) => r[0])).toEqual(["1. d4"]);
});
