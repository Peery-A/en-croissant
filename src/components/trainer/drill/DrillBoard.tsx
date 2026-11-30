import { Box } from "@mantine/core";
import { useElementSize } from "@mantine/hooks";
import type { Color, NormalMove } from "chessops";
import { parseSquare } from "chessops";
import { chessgroundDests, chessgroundMove } from "chessops/compat";
import { useAtomValue } from "jotai";
import { useContext, useState } from "react";
import { useStore } from "zustand";
import { Chessground } from "@/chessground/Chessground";
import PromotionModal from "@/components/boards/PromotionModal";
import { TreeStateContext } from "@/components/common/TreeStateContext";
import {
  eraseDrawablesOnClickAtom,
  moveHighlightAtom,
  showCoordinatesAtom,
  showDestsAtom,
} from "@/state/atoms";
import classes from "@/styles/Chessboard.module.css";
import { positionFromFen } from "@/utils/chessops";
import { getNodeAtPath } from "@/utils/treeReducer";

/**
 * Board for the drill tab. It shows the tab's tree (the drill position and, once
 * answered, the engine lines) and accepts a move only at the start position
 * while the position is unsolved.
 */
export default function DrillBoard({
  orientation,
  canMove,
  onMove,
}: {
  orientation: Color;
  canMove: boolean;
  onMove: (move: NormalMove) => void;
}) {
  const store = useContext(TreeStateContext)!;
  const root = useStore(store, (s) => s.root);
  const position = useStore(store, (s) => s.position);
  const boardShapes = useStore(store, (s) => s.currentNode().shapes);
  const setShapes = useStore(store, (s) => s.setShapes);
  const clearShapes = useStore(store, (s) => s.clearShapes);
  const moveHighlight = useAtomValue(moveHighlightAtom);
  const showDests = useAtomValue(showDestsAtom);
  const showCoordinates = useAtomValue(showCoordinatesAtom);
  const eraseDrawablesOnClick = useAtomValue(eraseDrawablesOnClickAtom);
  const [pendingMove, setPendingMove] = useState<NormalMove | null>(null);
  const { ref: parentRef, height: parentHeight } = useElementSize();

  const currentNode = getNodeAtPath(root, position);
  const [pos] = positionFromFen(currentNode.fen);
  const turn = pos?.turn ?? "white";
  const movable = canMove && position.length === 0;

  return (
    <Box w="100%" h="100%" ref={parentRef}>
      <Box
        className={classes.chessboard}
        onClick={() => {
          if (eraseDrawablesOnClick) clearShapes();
        }}
        style={{ maxWidth: parentHeight }}
      >
        <PromotionModal
          pendingMove={pendingMove}
          cancelMove={() => setPendingMove(null)}
          confirmMove={(p) => {
            if (pendingMove) {
              onMove({ ...pendingMove, promotion: p });
              setPendingMove(null);
            }
          }}
          turn={turn}
          orientation={orientation}
        />
        <Chessground
          animation={{ enabled: true }}
          coordinates={showCoordinates !== "no"}
          coordinatesOnSquares={showCoordinates === "all"}
          orientation={orientation}
          fen={currentNode.fen}
          turnColor={turn}
          check={moveHighlight && pos?.isCheck()}
          lastMove={
            moveHighlight && currentNode.move ? chessgroundMove(currentNode.move) : undefined
          }
          drawable={{
            enabled: true,
            visible: true,
            autoShapes: boardShapes,
            onChange: (shapes) => setShapes(shapes),
          }}
          movable={{
            free: false,
            color: movable ? turn : undefined,
            dests: movable && pos ? chessgroundDests(pos) : new Map(),
            showDests,
            events: {
              after: (orig, dest) => {
                const from = parseSquare(orig);
                const to = parseSquare(dest);
                if (from === undefined || to === undefined) return;
                const move: NormalMove = { from, to };
                const isPromotion =
                  pos?.board.get(from)?.role === "pawn" &&
                  ((dest[1] === "8" && turn === "white") || (dest[1] === "1" && turn === "black"));
                if (isPromotion) setPendingMove(move);
                else onMove(move);
              },
            },
          }}
        />
      </Box>
    </Box>
  );
}
