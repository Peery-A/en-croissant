import type { Color } from "chessops";
import { fenKey } from "./games";

/** Minimal tree shape; matches the app's TreeNode. */
export interface RepertoireNode {
    fen: string;
    san: string | null;
    children: RepertoireNode[];
}

export type DeviationKind =
    /** You played a move that is not in your repertoire. */
    | "you"
    /** Your opponent played a move your repertoire does not cover. */
    | "opponent"
    /** The game followed your repertoire until the prepared line ended. */
    | "end_of_prep"
    /** The game followed your repertoire for every move. */
    | "in_book"
    /** The game did not start from the repertoire's starting position. */
    | "not_applicable";

export interface DeviationResult {
    kind: DeviationKind;
    /** Ply index (0-based) of the first move outside the repertoire. */
    ply: number;
    /** FEN before the deviating move. */
    fen: string;
    played: string | null;
    /** Repertoire moves at that position. */
    expected: string[];
}

export function indexRepertoire(root: RepertoireNode): Map<string, RepertoireNode> {
    const index = new Map<string, RepertoireNode>();
    const stack = [root];
    while (stack.length) {
        const node = stack.pop()!;
        const key = fenKey(node.fen);
        const existing = index.get(key);
        // Prefer the occurrence with the most continuations.
        if (!existing || node.children.length > existing.children.length) {
            index.set(key, node);
        }
        stack.push(...node.children);
    }
    return index;
}

/**
 * Follows a game through a repertoire tree and reports where it left the tree.
 * Transpositions are followed: if a move is not a child of the current node but
 * the resulting position exists elsewhere in the tree, the walk continues there.
 *
 * @param fens positions before each ply plus the final one (length = sans + 1)
 */
export function findDeviation(
    root: RepertoireNode,
    sans: string[],
    fens: string[],
    userColor: Color,
    startTurn: Color = "white",
    index: Map<string, RepertoireNode> = indexRepertoire(root),
): DeviationResult {
    if (fens.length === 0 || fenKey(fens[0]) !== fenKey(root.fen)) {
        return { kind: "not_applicable", ply: 0, fen: fens[0] ?? "", played: null, expected: [] };
    }
    let node = root;
    for (let i = 0; i < sans.length; i++) {
        const child =
            node.children.find((c) => c.san === sans[i]) ?? index.get(fenKey(fens[i + 1]));
        if (child) {
            // Jump to the occurrence of this position with the most continuations.
            node = index.get(fenKey(child.fen)) ?? child;
            continue;
        }
        const expected = node.children.map((c) => c.san).filter((s): s is string => !!s);
        if (expected.length === 0) {
            return { kind: "end_of_prep", ply: i, fen: fens[i], played: sans[i], expected };
        }
        const moverIsWhite = (i % 2 === 0) === (startTurn === "white");
        const mover: Color = moverIsWhite ? "white" : "black";
        return {
            kind: mover === userColor ? "you" : "opponent",
            ply: i,
            fen: fens[i],
            played: sans[i],
            expected,
        };
    }
    return {
        kind: "in_book",
        ply: sans.length,
        fen: fens[fens.length - 1],
        played: null,
        expected: [],
    };
}

export function moveLabel(ply: number, san: string | null, startTurn: Color = "white"): string {
    const offset = startTurn === "white" ? 0 : 1;
    const moveNumber = Math.floor((ply + offset) / 2) + 1;
    const white = (ply + offset) % 2 === 0;
    return `${moveNumber}${white ? "." : "..."} ${san ?? ""}`.trim();
}
