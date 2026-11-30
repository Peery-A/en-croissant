import {
  Badge,
  Button,
  Group,
  Paper,
  Portal,
  ScrollArea,
  SegmentedControl,
  Select,
  Stack,
  Text,
  Title,
} from "@mantine/core";
import { useSessionStorage } from "@mantine/hooks";
import {
  IconArrowLeft,
  IconArrowRight,
  IconBulb,
  IconCheck,
  IconExternalLink,
  IconRefresh,
  IconX,
} from "@tabler/icons-react";
import { useNavigate } from "@tanstack/react-router";
import type { DrawShape } from "@lichess-org/chessground/draw";
import type { Key } from "@lichess-org/chessground/types";
import { makeUci, type NormalMove, parseUci } from "chessops";
import { useSetAtom } from "jotai";
import { useContext, useEffect, useMemo } from "react";
import { useStore } from "zustand";
import ChallengeHistory from "@/components/common/ChallengeHistory";
import GameNotation from "@/components/common/GameNotation";
import MoveControls from "@/components/common/MoveControls";
import { TreeStateContext } from "@/components/common/TreeStateContext";
import { tabsAtom } from "@/state/atoms";
import { positionFromFen } from "@/utils/chessops";
import { effectiveCategory, type TrainerBlunder } from "@/utils/trainer/blunders";
import { BLUNDER_CATEGORIES, CATEGORY_INFO } from "@/utils/trainer/classify";
import { buildDrillQueue } from "@/utils/trainer/drillQueue";
import { BOX_INTERVAL_DAYS, newCard, reviewCard } from "@/utils/trainer/srs";
import { evalForPlayer } from "../format";
import {
  type DrillSession,
  type DrillSide,
  drillSessionKey,
  drillTabName,
  newDrillSession,
  useOpenGameTab,
} from "../trainerTabs";
import { useTrainerData } from "../useTrainerData";
import DrillBoard from "./DrillBoard";

/** Plies of each engine line shown in the move list after answering. */
const LINE_PLIES = 10;

function arrow(uci: string, brush: string): DrawShape {
  return { orig: uci.slice(0, 2) as Key, dest: uci.slice(2, 4) as Key, brush };
}

export default function DrillTab({ id }: { id: string }) {
  const navigate = useNavigate();
  const openGameTab = useOpenGameTab();
  const setTabs = useSetAtom(tabsAtom);
  const { data, update } = useTrainerData();
  const [session, setSession] = useSessionStorage<DrillSession & { treeFor?: string | null }>({
    key: drillSessionKey(id),
    defaultValue: newDrillSession("all", "all"),
    getInitialValueInEffect: false,
  });

  const store = useContext(TreeStateContext)!;
  const rootFen = useStore(store, (s) => s.root.fen);
  const rootChildren = useStore(store, (s) => s.root.children.length);
  const setFen = useStore(store, (s) => s.setFen);
  const makeMoves = useStore(store, (s) => s.makeMoves);
  const makeMove = useStore(store, (s) => s.makeMove);
  const goToMove = useStore(store, (s) => s.goToMove);
  const setShapes = useStore(store, (s) => s.setShapes);

  const blunders = useMemo(
    () => Object.values(data?.games ?? {}).flatMap((g) => g.blunders ?? []),
    [data],
  );
  const byId = useMemo(() => new Map(blunders.map((b) => [b.id, b])), [blunders]);

  // Build the queue once the trainer data is loaded (and after a filter change).
  useEffect(() => {
    if (!data || session.queue !== null) return;
    setSession((s) => ({
      ...s,
      queue: buildDrillQueue(blunders, data.cards, s, Date.now()),
      index: 0,
    }));
  }, [data, blunders, session.queue, setSession]);

  const queue = (session.queue ?? []).filter((qid) => byId.has(qid));
  const index = Math.min(session.index, queue.length);
  const blunder: TrainerBlunder | undefined = byId.get(queue[index]);
  const game = blunder ? data?.games[blunder.gameKey] : undefined;
  const result = blunder ? session.results[blunder.id] : undefined;
  const attempt = blunder ? (session.attempts[blunder.id] ?? null) : null;

  // Keep the tab's board tree in step with the current position. The tree is
  // stored with the tab, so returning to the tab restores lines and position.
  useEffect(() => {
    if (!blunder) return;
    if (session.treeFor !== blunder.id || rootFen !== blunder.fen) {
      setFen(blunder.fen);
      setSession((s) => ({ ...s, treeFor: blunder.id }));
      return;
    }
    if (!result || rootChildren > 0) return;

    const best = (blunder.bestPv?.length ? blunder.bestPv : blunder.bestLineSan).slice(
      0,
      LINE_PLIES,
    );
    makeMoves({ payload: best, mainline: true, changeHeaders: false });
    goToMove([]);
    makeMoves({
      payload: [blunder.playedUci, ...(blunder.replyPv ?? []).slice(0, LINE_PLIES - 1)],
      mainline: false,
      changeHeaders: false,
    });
    goToMove([]);
    const tried = attempt ? parseUci(attempt) : undefined;
    if (tried && attempt !== blunder.bestUci && attempt !== blunder.playedUci) {
      makeMove({ payload: tried, changePosition: false, changeHeaders: false });
    }
    if (result === "incorrect") {
      setShapes([arrow(blunder.bestUci, "green")]);
      setShapes([arrow(blunder.playedUci, "red")]);
      if (attempt && attempt !== blunder.playedUci && attempt !== blunder.bestUci) {
        setShapes([arrow(attempt, "yellow")]);
      }
    } else {
      const children = store.getState().root.children;
      const i = children.findIndex((c) => c.move && makeUci(c.move) === attempt);
      goToMove([i === -1 ? 0 : i]);
    }
  }, [
    blunder,
    rootFen,
    rootChildren,
    result,
    attempt,
    session.treeFor,
    setFen,
    setSession,
    makeMoves,
    makeMove,
    goToMove,
    setShapes,
    store,
  ]);

  function record(correct: boolean, tried: string | null) {
    if (!blunder) return;
    const now = Date.now();
    update((prev) => ({
      ...prev,
      cards: {
        ...prev.cards,
        [blunder.id]: reviewCard(prev.cards[blunder.id] ?? newCard(now), correct, now),
      },
    }));
    setSession((s) => ({
      ...s,
      results: { ...s.results, [blunder.id]: correct ? "correct" : "incorrect" },
      attempts: { ...s.attempts, [blunder.id]: tried },
    }));
  }

  function handleMove(move: NormalMove) {
    if (!blunder || result) return;
    const [pos] = positionFromFen(blunder.fen);
    if (!pos || !pos.isLegal(move)) return;
    const uci = makeUci(move);
    const after = pos.clone();
    after.play(move);
    record(blunder.acceptUci.includes(uci) || after.isCheckmate(), uci);
  }

  function changeFilter(category: string, side: DrillSide) {
    setSession({ ...newDrillSession(category, side), treeFor: null });
    setTabs((tabs) =>
      tabs.map((t) => (t.value === id ? { ...t, name: drillTabName(category) } : t)),
    );
  }

  const right = Object.values(session.results).filter((r) => r === "correct").length;
  const wrong = Object.values(session.results).filter((r) => r === "incorrect").length;
  const card = blunder ? data?.cards[blunder.id] : undefined;
  const opponent = game ? (game.userColor === "white" ? game.game.black : game.game.white) : "";
  const category = blunder ? effectiveCategory(blunder) : null;

  const filterControls = (
    <Group gap="xs" wrap="nowrap">
      <Select
        size="xs"
        w={200}
        data={[
          { value: "all", label: "All causes" },
          ...BLUNDER_CATEGORIES.map((c) => ({ value: c, label: CATEGORY_INFO[c].label })),
        ]}
        value={session.category}
        onChange={(v) => changeFilter(v ?? "all", session.side)}
        allowDeselect={false}
      />
      <SegmentedControl
        size="xs"
        value={session.side}
        onChange={(v) => changeFilter(session.category, v as DrillSide)}
        data={[
          { value: "all", label: "Both" },
          { value: "white", label: "White" },
          { value: "black", label: "Black" },
        ]}
      />
    </Group>
  );

  let panel: React.ReactNode;
  if (!data || session.queue === null) {
    panel = <Text c="dimmed">Loading your mistakes…</Text>;
  } else if (queue.length === 0) {
    panel = (
      <Stack>
        <Text>
          {blunders.length === 0
            ? 'No mistakes yet. Run "Analyze games" on the Trainer page first.'
            : "Nothing is due for this filter. Missed positions come back after 10 minutes; solved ones space out over days."}
        </Text>
        {blunders.length > 0 && !session.includeNotDue && (
          <Button
            variant="default"
            leftSection={<IconRefresh size="1rem" />}
            onClick={() => setSession((s) => ({ ...s, includeNotDue: true, queue: null }))}
          >
            Drill them anyway
          </Button>
        )}
      </Stack>
    );
  } else if (!blunder) {
    const missed = queue.filter((qid) => session.results[qid] === "incorrect");
    panel = (
      <Stack>
        <Title order={4}>Session done</Title>
        <Text>
          {right} right, {wrong} wrong out of {queue.length}.
        </Text>
        <Group>
          {missed.length > 0 && (
            <Button
              leftSection={<IconRefresh size="1rem" />}
              onClick={() =>
                setSession((s) => ({
                  ...s,
                  queue: missed,
                  index: 0,
                  results: {},
                  attempts: {},
                  treeFor: null,
                }))
              }
            >
              Retry the {missed.length} missed
            </Button>
          )}
          <Button
            variant="default"
            onClick={() => setSession((s) => ({ ...s, queue: null, treeFor: null }))}
          >
            Check for more due positions
          </Button>
        </Group>
      </Stack>
    );
  } else {
    panel = (
      <Stack gap="sm">
        <Stack gap={2}>
          <Title order={4}>
            {result
              ? "Review the lines below"
              : `${blunder.userColor === "white" ? "White" : "Black"} to move. Find the best move.`}
          </Title>
          <Text size="sm" c="dimmed">
            From your game vs {opponent}
            {game?.game.date ? ` (${game.game.date})` : ""}, move {blunder.moveLabel.split(" ")[0]}
          </Text>
          {card && (
            <Text size="xs" c="dimmed">
              Box {card.box + 1} of {BOX_INTERVAL_DAYS.length} · {card.correct}/{card.attempts}{" "}
              correct overall
            </Text>
          )}
        </Stack>

        {result && category && (
          <Stack gap={6}>
            <Group gap="xs">
              {result === "correct" ? (
                <Badge color="green" leftSection={<IconCheck size="0.8rem" />}>
                  Correct
                </Badge>
              ) : (
                <Badge color="red" leftSection={<IconX size="0.8rem" />}>
                  Missed
                </Badge>
              )}
              <Badge color={CATEGORY_INFO[category].color} variant="light">
                {CATEGORY_INFO[category].label}
              </Badge>
            </Group>
            <Text size="sm">
              Best: <b>{blunder.bestSan}</b> ({evalForPlayer(blunder.evalBefore, blunder.userColor)}
              ). In the game you played <b>{blunder.playedSan}</b> (
              {evalForPlayer(blunder.evalAfter, blunder.userColor)}).
            </Text>
            <Text size="sm" c="dimmed">
              {CATEGORY_INFO[category].description}
            </Text>
            <Text size="xs" c="dimmed">
              The move list has the engine's line as the main line and your game move with the
              opponent's best reply as a variation. Step through them with the arrows or the arrow
              keys.
              {result === "incorrect" && " Arrows: green best move, red your game move."}
            </Text>
          </Stack>
        )}

        <Group gap="xs">
          {!result ? (
            <Button
              variant="default"
              leftSection={<IconBulb size="1rem" />}
              onClick={() => record(false, null)}
            >
              Show answer
            </Button>
          ) : (
            <Button
              rightSection={<IconArrowRight size="1rem" />}
              onClick={() => setSession((s) => ({ ...s, index: index + 1 }))}
            >
              Next
            </Button>
          )}
          {game && (
            <Button
              variant="default"
              leftSection={<IconExternalLink size="1rem" />}
              onClick={() => openGameTab(game, blunder.ply)}
            >
              Open game in a tab
            </Button>
          )}
        </Group>
      </Stack>
    );
  }

  return (
    <>
      <Portal target="#left" style={{ height: "100%" }}>
        <DrillBoard
          orientation={blunder?.userColor ?? "white"}
          canMove={!!blunder && !result}
          onMove={handleMove}
        />
      </Portal>
      <Portal target="#topRight" style={{ height: "100%" }}>
        <Paper h="100%" withBorder p="md" style={{ overflow: "hidden" }}>
          <ScrollArea h="100%" offsetScrollbars>
            <Stack gap="md">
              <Group justify="space-between" wrap="wrap" gap="xs">
                {filterControls}
                <Button
                  size="xs"
                  variant="subtle"
                  leftSection={<IconArrowLeft size="0.9rem" />}
                  onClick={() => navigate({ to: "/trainer" })}
                >
                  Trainer
                </Button>
              </Group>
              <Text size="xs" c="dimmed">
                {queue.length > 0 &&
                  `Position ${Math.min(index + 1, queue.length)} of ${queue.length} · `}
                {right} right, {wrong} wrong this session
              </Text>
              {panel}
            </Stack>
          </ScrollArea>
        </Paper>
      </Portal>
      <Portal target="#bottomRight" style={{ height: "100%" }}>
        <Stack h="100%" gap="xs">
          {queue.length > 0 && (
            <Paper withBorder p="md" mih="5rem">
              <ScrollArea h="100%" offsetScrollbars>
                <ChallengeHistory
                  challenges={queue.map((qid) => ({
                    completion: session.results[qid] ?? "incomplete",
                    label: "",
                  }))}
                  current={index}
                  select={(i) => setSession((s) => ({ ...s, index: i }))}
                />
              </ScrollArea>
            </Paper>
          )}
          <Stack flex={1} gap="xs">
            <GameNotation />
            <MoveControls readOnly />
          </Stack>
        </Stack>
      </Portal>
    </>
  );
}
