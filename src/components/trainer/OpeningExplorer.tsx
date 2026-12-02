import {
  ActionIcon,
  Badge,
  Box,
  Button,
  Group,
  Paper,
  SegmentedControl,
  Stack,
  Table,
  Text,
  Tooltip,
  UnstyledButton,
} from "@mantine/core";
import {
  IconChevronLeft,
  IconChevronRight,
  IconChevronsLeft,
  IconExternalLink,
} from "@tabler/icons-react";
import type { DrawShape } from "@lichess-org/chessground/draw";
import type { Key } from "@lichess-org/chessground/types";
import { type Color, makeSquare, parseSquare } from "chessops";
import { chessgroundDests } from "chessops/compat";
import { INITIAL_FEN, makeFen } from "chessops/fen";
import { makeSanAndPlay, parseSan } from "chessops/san";
import { useAtomValue } from "jotai";
import { useMemo, useState } from "react";
import { Chessground } from "@/chessground/Chessground";
import { moveHighlightAtom, showCoordinatesAtom, showDestsAtom } from "@/state/atoms";
import classes from "@/styles/Chessboard.module.css";
import { positionFromFen } from "@/utils/chessops";
import type { RepertoireNode } from "@/utils/trainer/deviation";
import { fenKey } from "@/utils/trainer/games";
import { plyLabel } from "@/utils/trainer/openingReplies";
import {
  buildOpeningTree,
  type ExplorerRow,
  explorerRows,
  type MoveCoverage,
} from "@/utils/trainer/openingTree";
import type { ReplyGame } from "@/utils/trainer/openingReplies";

/** Explorer depth: positions up to move 25. */
const MAX_PLY = 50;

interface Step {
  san: string;
  fen: string;
  from: Key;
  to: Key;
}

/** Replays SAN moves from the start; stops at the first illegal one. */
function replay(sans: string[]): Step[] {
  const [pos] = positionFromFen(INITIAL_FEN);
  if (!pos) return [];
  const out: Step[] = [];
  for (const san of sans) {
    const move = parseSan(pos, san);
    if (!move || !("from" in move)) break;
    const normalized = makeSanAndPlay(pos, move);
    out.push({
      san: normalized,
      fen: makeFen(pos.toSetup()),
      from: makeSquare(move.from),
      to: makeSquare(move.to),
    });
  }
  return out;
}

const COVERAGE_LABEL: Record<
  "opponent" | "you",
  Record<Exclude<MoveCoverage, "none">, { label: string; color: string; tip: string }>
> = {
  opponent: {
    in: { label: "Answered", color: "green", tip: "Your repertoire has an answer to this move." },
    not: {
      label: "Not covered",
      color: "red",
      tip: "Your repertoire reaches this position but has no answer to this move.",
    },
    outside: {
      label: "Off repertoire",
      color: "gray",
      tip: "Your repertoire does not reach this position.",
    },
  },
  you: {
    in: { label: "Repertoire", color: "green", tip: "This move is in your repertoire." },
    not: {
      label: "Not repertoire",
      color: "orange",
      tip: "Your repertoire has a different move here.",
    },
    outside: {
      label: "Off repertoire",
      color: "gray",
      tip: "Your repertoire does not reach this position.",
    },
  },
};

export default function OpeningExplorer({
  games,
  color,
  onColorChange,
  repertoire,
  path,
  onPathChange,
  onOpenAnalysis,
}: {
  games: ReplyGame[];
  color: Color;
  onColorChange: (c: Color) => void;
  repertoire?: Map<string, RepertoireNode>;
  /** SAN moves from the start to the shown position. */
  path: string[];
  onPathChange: (path: string[]) => void;
  onOpenAnalysis: (sans: string[]) => void;
}) {
  const moveHighlight = useAtomValue(moveHighlightAtom);
  const showDests = useAtomValue(showDestsAtom);
  const showCoordinates = useAtomValue(showCoordinatesAtom);
  const [hovered, setHovered] = useState<string | null>(null);

  const tree = useMemo(() => buildOpeningTree(games, color, MAX_PLY), [games, color]);
  const steps = useMemo(() => replay(path), [path]);
  const fen = steps.at(-1)?.fen ?? INITIAL_FEN;
  const [pos] = positionFromFen(fen);
  const turn: Color = pos?.turn ?? "white";
  const mover = turn === color ? "you" : "opponent";
  const rows = explorerRows(tree, fen, repertoire);
  const positionGames = tree.get(fenKey(fen))?.games ?? 0;
  const played = rows.reduce((n, r) => n + r.games, 0);
  const last = steps.at(-1);

  function go(sans: string[]) {
    setHovered(null);
    onPathChange(sans);
  }

  function arrowFor(san: string, brush: string): DrawShape | null {
    if (!pos) return null;
    const move = parseSan(pos, san);
    if (!move || !("from" in move)) return null;
    return { orig: makeSquare(move.from), dest: makeSquare(move.to), brush };
  }
  const shapes: DrawShape[] = [];
  if (hovered) {
    const a = arrowFor(hovered, "green");
    if (a) shapes.push(a);
  } else {
    // The most common moves, faint.
    for (const r of rows.filter((r) => r.games > 0).slice(0, 3)) {
      const a = arrowFor(r.san, "paleBlue");
      if (a) shapes.push(a);
    }
  }

  return (
    <Group align="flex-start" gap="md" wrap="wrap">
      <Stack gap="xs" w={{ base: "100%", sm: 380 }}>
        <Box className={classes.chessboard} w="100%">
          <Chessground
            animation={{ enabled: true }}
            coordinates={showCoordinates !== "no"}
            coordinatesOnSquares={showCoordinates === "all"}
            orientation={color}
            fen={fen}
            turnColor={turn}
            check={pos?.isCheck()}
            lastMove={moveHighlight && last ? [last.from, last.to] : undefined}
            drawable={{ enabled: true, visible: true, autoShapes: shapes }}
            movable={{
              free: false,
              color: turn,
              dests: pos ? chessgroundDests(pos) : new Map(),
              showDests,
              events: {
                after: (orig, dest) => {
                  const from = parseSquare(orig);
                  const to = parseSquare(dest);
                  if (!pos || from === undefined || to === undefined) return;
                  const promotion =
                    pos.board.get(from)?.role === "pawn" &&
                    ((dest[1] === "8" && turn === "white") || (dest[1] === "1" && turn === "black"))
                      ? "queen"
                      : undefined;
                  const p = pos.clone();
                  go([...path, makeSanAndPlay(p, { from, to, promotion })]);
                },
              },
            }}
          />
        </Box>
        <Group justify="space-between">
          <Group gap={4}>
            <Tooltip label="Start position">
              <ActionIcon variant="default" onClick={() => go([])} disabled={!path.length}>
                <IconChevronsLeft size="1rem" />
              </ActionIcon>
            </Tooltip>
            <Tooltip label="Back one move">
              <ActionIcon
                variant="default"
                onClick={() => go(path.slice(0, -1))}
                disabled={!path.length}
              >
                <IconChevronLeft size="1rem" />
              </ActionIcon>
            </Tooltip>
            <Tooltip label="Most common move">
              <ActionIcon
                variant="default"
                onClick={() => rows[0]?.games && go([...path, rows[0].san])}
                disabled={!rows[0]?.games}
              >
                <IconChevronRight size="1rem" />
              </ActionIcon>
            </Tooltip>
          </Group>
          <SegmentedControl
            size="xs"
            value={color}
            onChange={(v) => onColorChange(v as Color)}
            data={[
              { value: "white", label: "As White" },
              { value: "black", label: "As Black" },
            ]}
          />
        </Group>
      </Stack>

      <Stack gap="xs" flex={1} miw={320}>
        <Paper withBorder px="sm" py={6}>
          <Group justify="space-between" wrap="nowrap" gap="xs">
            <Text size="sm" style={{ lineHeight: 1.8 }}>
              {steps.length === 0 ? (
                <Text span c="dimmed" size="sm">
                  Start position. Click a move or play one on the board.
                </Text>
              ) : (
                steps.map((s, i) => (
                  <UnstyledButton
                    key={i}
                    onClick={() => go(path.slice(0, i + 1))}
                    px={3}
                    style={{
                      borderRadius: 4,
                      fontWeight: i === steps.length - 1 ? 700 : undefined,
                    }}
                  >
                    <Text span size="sm">
                      {i % 2 === 0 ? `${i / 2 + 1}. ` : ""}
                      {s.san}
                    </Text>
                  </UnstyledButton>
                ))
              )}
            </Text>
            <Tooltip label="Open this position in an analysis tab with your games">
              <ActionIcon variant="subtle" onClick={() => onOpenAnalysis(path)}>
                <IconExternalLink size="1rem" />
              </ActionIcon>
            </Tooltip>
          </Group>
        </Paper>

        <Text size="sm" c="dimmed">
          {positionGames === 0
            ? "None of your games reached this position."
            : mover === "opponent"
              ? `Opponent to move. Their replies in the ${positionGames} games that reached this position.`
              : `You to move. Your moves in the ${positionGames} games that reached this position.`}
        </Text>

        {rows.length > 0 && (
          <Table highlightOnHover verticalSpacing={6}>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Move</Table.Th>
                <Table.Th>Games</Table.Th>
                <Table.Th w="35%">Your result</Table.Th>
                {repertoire && <Table.Th>Repertoire</Table.Th>}
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody onMouseLeave={() => setHovered(null)}>
              {rows.map((r) => (
                <MoveRow
                  key={r.san}
                  row={r}
                  label={plyLabel(steps.length, r.san)}
                  share={played ? r.games / played : 0}
                  coverage={repertoire ? COVERAGE_LABEL[mover][r.coverage as "in"] : null}
                  onHover={() => setHovered(r.san)}
                  onClick={() => go([...path, r.san])}
                />
              ))}
            </Table.Tbody>
          </Table>
        )}
        {played > 0 && played < positionGames && (
          <Text size="xs" c="dimmed">
            {positionGames - played} games ended here or went past move {MAX_PLY / 2}.
          </Text>
        )}
        {path.length > 0 && positionGames === 0 && (
          <Button variant="subtle" w="fit-content" onClick={() => go(path.slice(0, -1))}>
            Back
          </Button>
        )}
      </Stack>
    </Group>
  );
}

function MoveRow({
  row: r,
  label,
  share,
  coverage,
  onHover,
  onClick,
}: {
  row: ExplorerRow;
  label: string;
  share: number;
  coverage: { label: string; color: string; tip: string } | null;
  onHover: () => void;
  onClick: () => void;
}) {
  const scored = r.wins + r.draws + r.losses;
  return (
    <Table.Tr style={{ cursor: "pointer" }} onMouseEnter={onHover} onClick={onClick}>
      <Table.Td>
        <Text fw={600} size="sm" c={r.games === 0 ? "dimmed" : undefined}>
          {label}
        </Text>
      </Table.Td>
      <Table.Td>
        <Text size="sm" c={r.games === 0 ? "dimmed" : undefined} style={{ whiteSpace: "nowrap" }}>
          {r.games}
          {r.games > 0 && (
            <Text span size="xs" c="dimmed">
              {" "}
              {Math.round(share * 100)}%
            </Text>
          )}
        </Text>
      </Table.Td>
      <Table.Td>
        {scored > 0 ? (
          <Tooltip label={`${r.wins} won, ${r.draws} drawn, ${r.losses} lost`}>
            <ResultBar wins={r.wins} draws={r.draws} losses={r.losses} />
          </Tooltip>
        ) : (
          <Text size="xs" c="dimmed">
            {r.games === 0 ? "Not played yet" : "–"}
          </Text>
        )}
      </Table.Td>
      {coverage && (
        <Table.Td>
          <Tooltip label={coverage.tip}>
            <Badge size="sm" variant="light" color={coverage.color}>
              {coverage.label}
            </Badge>
          </Tooltip>
        </Table.Td>
      )}
    </Table.Tr>
  );
}

/** Lichess-style stacked bar: won / drawn / lost, from your side. */
function ResultBar({ wins, draws, losses }: { wins: number; draws: number; losses: number }) {
  const total = wins + draws + losses;
  const parts = [
    { n: wins, bg: "var(--mantine-color-green-filled)" },
    { n: draws, bg: "var(--mantine-color-gray-5)" },
    { n: losses, bg: "var(--mantine-color-red-filled)" },
  ];
  return (
    <Group
      gap={0}
      wrap="nowrap"
      h={18}
      style={{ borderRadius: 4, overflow: "hidden", minWidth: 120 }}
    >
      {parts.map(
        (p, i) =>
          p.n > 0 && (
            <Box
              key={i}
              h="100%"
              bg={p.bg}
              style={{
                width: `${(p.n / total) * 100}%`,
                color: "white",
                fontSize: 11,
                lineHeight: "18px",
                textAlign: "center",
                overflow: "hidden",
              }}
            >
              {p.n / total >= 0.15 ? `${Math.round((p.n / total) * 100)}%` : ""}
            </Box>
          ),
      )}
    </Group>
  );
}
