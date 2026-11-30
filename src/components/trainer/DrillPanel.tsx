import { Badge, Box, Button, Group, Paper, Select, Stack, Text, Title } from "@mantine/core";
import { IconArrowRight, IconBulb, IconCheck, IconExternalLink, IconX } from "@tabler/icons-react";
import type { DrawShape } from "@lichess-org/chessground/draw";
import type { Key } from "@lichess-org/chessground/types";
import { makeUci, type NormalMove, parseSquare, parseUci } from "chessops";
import { chessgroundDests } from "chessops/compat";
import { makeFen } from "chessops/fen";
import { useAtom, useAtomValue } from "jotai";
import { useMemo, useState } from "react";
import { Chessground } from "@/chessground/Chessground";
import { showCoordinatesAtom, showDestsAtom } from "@/state/atoms";
import classes from "@/styles/Chessboard.module.css";
import { positionFromFen } from "@/utils/chessops";
import { effectiveCategory, type TrainerBlunder } from "@/utils/trainer/blunders";
import { BLUNDER_CATEGORIES, CATEGORY_INFO } from "@/utils/trainer/classify";
import { BOX_INTERVAL_DAYS, isDue, newCard, reviewCard } from "@/utils/trainer/srs";
import { drillCategoryAtom } from "@/utils/trainer/store";
import { evalForPlayer } from "./format";
import { useOpenGame } from "./MistakesPanel";
import { useTrainerData } from "./useTrainerData";

type Status = "solving" | "correct" | "wrong";

function uciToKeys(uci: string): [Key, Key] {
  return [uci.slice(0, 2) as Key, uci.slice(2, 4) as Key];
}

export default function DrillPanel() {
  const category = useAtomValue(drillCategoryAtom);
  return <DrillSession key={category} />;
}

function DrillSession() {
  const { data, update } = useTrainerData();
  const [category, setCategory] = useAtom(drillCategoryAtom);
  const showCoordinates = useAtomValue(showCoordinatesAtom);
  const showDests = useAtomValue(showDestsAtom);
  const openGame = useOpenGame();

  // The queue is fixed for the session (this component remounts when the
  // filter changes), so answering a card does not reshuffle it.
  const [sessionStart] = useState(() => Date.now());
  const [queue] = useState(() => {
    const now = sessionStart;
    const all = Object.values(data?.games ?? {}).flatMap((g) => g.blunders ?? []);
    return all
      .filter((b) => category === "all" || effectiveCategory(b) === category)
      .filter((b) => isDue(data?.cards[b.id], now))
      .sort((a, b) => {
        const ca = data?.cards[a.id];
        const cb = data?.cards[b.id];
        return (ca?.due ?? 0) - (cb?.due ?? 0) || b.winDrop - a.winDrop;
      });
  });

  const [index, setIndex] = useState(0);
  const [status, setStatus] = useState<Status>("solving");
  const [attempt, setAttempt] = useState<string | null>(null);
  const [score, setScore] = useState({ right: 0, wrong: 0 });

  const puzzle: TrainerBlunder | undefined = queue[index];
  const game = puzzle ? data?.games[puzzle.gameKey] : undefined;

  const counts = useMemo(() => {
    const all = Object.values(data?.games ?? {}).flatMap((g) => g.blunders ?? []);
    const now = sessionStart;
    return {
      total: all.length,
      due: all.filter((b) => isDue(data?.cards[b.id], now)).length,
    };
  }, [data, sessionStart]);

  function record(correct: boolean) {
    if (!puzzle) return;
    const now = Date.now();
    update((prev) => ({
      ...prev,
      cards: {
        ...prev.cards,
        [puzzle.id]: reviewCard(prev.cards[puzzle.id] ?? newCard(now), correct, now),
      },
    }));
    setScore((s) => (correct ? { ...s, right: s.right + 1 } : { ...s, wrong: s.wrong + 1 }));
  }

  function handleMove(move: NormalMove) {
    if (!puzzle || status !== "solving") return;
    const [pos] = positionFromFen(puzzle.fen);
    if (!pos) return;
    const role = pos.board.getRole(move.from);
    const rank = Math.floor(move.to / 8);
    if (role === "pawn" && (rank === 7 || rank === 0)) {
      move = { ...move, promotion: "queen" };
    }
    if (!pos.isLegal(move)) return;
    const uci = makeUci(move);
    const after = pos.clone();
    after.play(move);
    const correct = puzzle.acceptUci.includes(uci) || after.isCheckmate();
    setAttempt(uci);
    setStatus(correct ? "correct" : "wrong");
    record(correct);
  }

  function reveal() {
    setAttempt(null);
    setStatus("wrong");
    record(false);
  }

  function next() {
    setIndex((i) => i + 1);
    setStatus("solving");
    setAttempt(null);
  }

  const categoryOptions = [
    { value: "all", label: "All causes" },
    ...BLUNDER_CATEGORIES.map((c) => ({ value: c, label: CATEGORY_INFO[c].label })),
  ];

  const header = (
    <Group justify="space-between">
      <Select
        data={categoryOptions}
        value={category}
        onChange={(v) => setCategory(v ?? "all")}
        allowDeselect={false}
        w={260}
      />
      <Text size="sm" c="dimmed">
        {counts.due} due of {counts.total} · this session: {score.right} right, {score.wrong} wrong
      </Text>
    </Group>
  );

  if (!puzzle) {
    return (
      <Stack>
        {header}
        <Paper withBorder p="xl">
          <Text>
            {counts.total === 0
              ? 'No mistakes to drill yet. Run "Analyze games" first.'
              : "Nothing due right now for this filter. Come back later; missed positions return in 10 minutes and learned ones space out over days."}
          </Text>
        </Paper>
      </Stack>
    );
  }

  const [pos] = positionFromFen(puzzle.fen);
  let fen = puzzle.fen;
  let lastMove: Key[] | undefined;
  if (attempt && status === "correct" && pos) {
    const after = pos.clone();
    const m = parseUci(attempt);
    if (m) {
      after.play(m);
      fen = makeFen(after.toSetup());
      lastMove = uciToKeys(attempt);
    }
  }

  const shapes: DrawShape[] = [];
  if (status === "wrong") {
    const [o, d] = uciToKeys(puzzle.bestUci);
    shapes.push({ orig: o, dest: d, brush: "green" });
    const [po, pd] = uciToKeys(puzzle.playedUci);
    shapes.push({ orig: po, dest: pd, brush: "red" });
    if (attempt && attempt !== puzzle.playedUci) {
      const [ao, ad] = uciToKeys(attempt);
      shapes.push({ orig: ao, dest: ad, brush: "yellow" });
    }
  }

  const card = data?.cards[puzzle.id];
  const opponent = game ? (game.userColor === "white" ? game.game.black : game.game.white) : "";

  return (
    <Stack>
      {header}
      <Group align="flex-start" wrap="wrap" gap="lg">
        <Box w={{ base: "100%", sm: 520 }}>
          <Box className={classes.chessboard}>
            <Chessground
              key={puzzle.id}
              fen={fen}
              orientation={puzzle.userColor}
              turnColor={status === "solving" ? (pos?.turn ?? "white") : undefined}
              coordinates={showCoordinates !== "no"}
              lastMove={lastMove}
              animation={{ enabled: true }}
              movable={{
                free: false,
                color: status === "solving" ? (pos?.turn ?? "white") : undefined,
                dests: pos && status === "solving" ? chessgroundDests(pos) : new Map(),
                showDests,
                events: {
                  after: (orig, dest) => {
                    const from = parseSquare(orig);
                    const to = parseSquare(dest);
                    if (from !== undefined && to !== undefined) handleMove({ from, to });
                  },
                },
              }}
              drawable={{ enabled: true, visible: true, autoShapes: shapes }}
            />
          </Box>
        </Box>

        <Stack flex={1} miw={260} maw={420}>
          <Paper withBorder p="md">
            <Stack gap="xs">
              <Title order={4}>
                {puzzle.userColor === "white" ? "White" : "Black"} to move. Find the best move.
              </Title>
              <Text size="sm" c="dimmed">
                From your game vs {opponent}
                {game?.game.date ? ` (${game.game.date})` : ""}, move{" "}
                {puzzle.moveLabel.split(" ")[0]}
              </Text>
              {card && (
                <Text size="xs" c="dimmed">
                  Box {card.box + 1} of {BOX_INTERVAL_DAYS.length} · {card.correct}/{card.attempts}{" "}
                  correct
                </Text>
              )}
            </Stack>
          </Paper>

          {status === "solving" && (
            <Button variant="default" leftSection={<IconBulb size="1rem" />} onClick={reveal}>
              Show answer
            </Button>
          )}

          {status !== "solving" && (
            <Paper withBorder p="md">
              <Stack gap="xs">
                <Group gap="xs">
                  {status === "correct" ? (
                    <Badge color="green" leftSection={<IconCheck size="0.8rem" />}>
                      Correct
                    </Badge>
                  ) : (
                    <Badge color="red" leftSection={<IconX size="0.8rem" />}>
                      Missed
                    </Badge>
                  )}
                  <Badge color={CATEGORY_INFO[effectiveCategory(puzzle)].color} variant="light">
                    {CATEGORY_INFO[effectiveCategory(puzzle)].label}
                  </Badge>
                </Group>
                <Text size="sm">
                  Best: <b>{puzzle.bestSan}</b> (
                  {evalForPlayer(puzzle.evalBefore, puzzle.userColor)})
                </Text>
                <Text size="sm">
                  In the game you played <b>{puzzle.playedSan}</b> (
                  {evalForPlayer(puzzle.evalAfter, puzzle.userColor)}).
                </Text>
                <Text size="sm" c="dimmed">
                  {CATEGORY_INFO[effectiveCategory(puzzle)].description}
                </Text>
                <Text size="sm" c="dimmed">
                  Engine line: {puzzle.bestLineSan.join(" ")}
                </Text>
                {status === "wrong" && (
                  <Text size="xs" c="dimmed">
                    Green: best move. Red: your game move.
                    {attempt && attempt !== puzzle.playedUci ? " Yellow: your answer." : ""}
                  </Text>
                )}
                <Group mt="xs">
                  <Button rightSection={<IconArrowRight size="1rem" />} onClick={next}>
                    Next
                  </Button>
                  {game && (
                    <Button
                      variant="default"
                      leftSection={<IconExternalLink size="1rem" />}
                      onClick={() => openGame(game, puzzle.ply)}
                    >
                      Open game
                    </Button>
                  )}
                </Group>
              </Stack>
            </Paper>
          )}
          <Text size="xs" c="dimmed">
            {index + 1} of {queue.length} in this session. Pawn promotions are played as a queen.
          </Text>
        </Stack>
      </Group>
    </Stack>
  );
}
