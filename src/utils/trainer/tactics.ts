/**
 * Board-level tactic helpers shared by mistake classification and puzzle themes.
 */
import {
    attacks,
    between,
    Chess,
    type Color,
    isNormal,
    type Move,
    opposite,
    parseUci,
    type Role,
    type Square,
} from "chessops";
import { makeFen, parseFen } from "chessops/fen";

export const PIECE_VALUE: Record<Role, number> = {
    pawn: 1,
    knight: 3,
    bishop: 3,
    rook: 5,
    queen: 9,
    king: 100,
};

export function positionFrom(fen: string): Chess | null {
    const setup = parseFen(fen);
    if (setup.isErr) return null;
    const pos = Chess.fromSetup(setup.value);
    return pos.isOk ? pos.value : null;
}

/** Total non-king material for one side. */
function material(pos: Chess, color: Color): number {
    let total = 0;
    for (const sq of pos.board[color]) {
        const role = pos.board.getRole(sq);
        if (role && role !== "king") total += PIECE_VALUE[role];
    }
    return total;
}

export function materialBalance(pos: Chess, color: Color): number {
    return material(pos, color) - material(pos, opposite(color));
}

/** Non-pawn, non-king material of both sides. Endgame when this is low. */
export function pieceMaterial(pos: Chess): number {
    let total = 0;
    for (const sq of pos.board.occupied) {
        const role = pos.board.getRole(sq);
        if (role && role !== "king" && role !== "pawn") total += PIECE_VALUE[role];
    }
    return total;
}

export function isEndgame(pos: Chess): boolean {
    return pieceMaterial(pos) <= 20;
}

export function attackersOf(pos: Chess, square: Square, color: Color): Square[] {
    return Array.from(pos.kingAttackers(square, color, pos.board.occupied));
}

function lowestAttackerValue(pos: Chess, square: Square, color: Color): number {
    const values = attackersOf(pos, square, color).map((sq) => {
        const role = pos.board.getRole(sq);
        return role ? PIECE_VALUE[role] : 100;
    });
    return values.length ? Math.min(...values) : Number.POSITIVE_INFINITY;
}

/**
 * Whether the piece on `square` (owned by `owner`) can be won by the opponent:
 * attacked and either undefended or attacked by a cheaper piece.
 */
export function isHanging(pos: Chess, square: Square, owner: Color): boolean {
    const role = pos.board.getRole(square);
    if (!role || role === "king") return false;
    const enemy = opposite(owner);
    const cheapestAttacker = lowestAttackerValue(pos, square, enemy);
    if (!Number.isFinite(cheapestAttacker)) return false;
    const defended = attackersOf(pos, square, owner).length > 0;
    return !defended || cheapestAttacker < PIECE_VALUE[role];
}

export function capturedOn(pos: Chess, move: Move): { square: Square; role: Role } | null {
    if (!isNormal(move)) return null;
    const role = pos.board.getRole(move.to);
    if (role) return { square: move.to, role };
    const mover = pos.board.getRole(move.from);
    if (mover === "pawn" && pos.epSquare === move.to) {
        const sq = move.to + (pos.turn === "white" ? -8 : 8);
        return { square: sq, role: "pawn" };
    }
    return null;
}

/**
 * Plays a principal variation and returns the material change for `color`.
 * Plays at least `minPlies` and keeps going while the next move is a capture,
 * so recaptures are counted.
 */
export function pvMaterialSwing(
    fen: string,
    pv: string[],
    color: Color,
    minPlies = 6,
    maxPlies = 16,
): number {
    const pos = positionFrom(fen);
    if (!pos) return 0;
    const start = materialBalance(pos, color);
    for (let i = 0; i < pv.length && i < maxPlies; i++) {
        const move = parseUci(pv[i]);
        if (!move || !pos.isLegal(move)) break;
        if (i >= minPlies && !capturedOn(pos, move)) break;
        pos.play(move);
    }
    return materialBalance(pos, color) - start;
}

/** Whether the piece on `square`, owned by `owner`, is a target worth a tactic. */
function isTarget(pos: Chess, square: Square, owner: Color, attackerValue: number): boolean {
    const role = pos.board.getRole(square);
    if (!role || role === "pawn") return false;
    if (role === "king") return true;
    const defended = attackersOf(pos, square, owner).length > 0;
    return !defended || PIECE_VALUE[role] > attackerValue;
}

/** Valuable targets attacked by the piece on `from` that the owner cannot hold. */
export function forkTargets(pos: Chess, from: Square, owner: Color): Square[] {
    const piece = pos.board.get(from);
    if (!piece) return [];
    const victim = opposite(owner);
    const attacked = attacks(piece, from, pos.board.occupied).intersect(pos.board[victim]);
    return Array.from(attacked).filter((sq) => isTarget(pos, sq, victim, PIECE_VALUE[piece.role]));
}

/**
 * Fork for puzzle purposes: two or more targets the victim cannot hold, where
 * an undefended pawn also counts as long as at least one target is a piece.
 */
function isDoubleAttack(pos: Chess, from: Square, attacker: Color): boolean {
    const pieces = forkTargets(pos, from, attacker);
    if (pieces.length >= 2) return true;
    if (pieces.length === 0) return false;
    const piece = pos.board.get(from);
    if (!piece) return false;
    const victim = opposite(attacker);
    const pawns = attacks(piece, from, pos.board.occupied)
        .intersect(pos.board[victim])
        .intersect(pos.board.pawn);
    for (const sq of pawns) {
        if (pos.kingAttackers(sq, victim, pos.board.occupied).isEmpty()) return true;
    }
    return false;
}

function isSlider(role: Role | undefined): boolean {
    return role === "bishop" || role === "rook" || role === "queen";
}

/** Non-pawn enemy pieces (king included) attacked from `from`. */
function attackedPieces(pos: Chess, from: Square, victim: Color): Square[] {
    const piece = pos.board.get(from);
    if (!piece) return [];
    return Array.from(attacks(piece, from, pos.board.occupied).intersect(pos.board[victim])).filter(
        (sq) => pos.board.getRole(sq) !== "pawn",
    );
}

/** Pin or skewer created by the slider on `from`: a target with another piece behind it. */
function lineTactic(pos: Chess, from: Square, victim: Color): "pin" | "skewer" | null {
    const piece = pos.board.get(from);
    if (!piece || !isSlider(piece.role)) return null;
    for (const front of attackedPieces(pos, from, victim)) {
        const xray = attacks(piece, from, pos.board.occupied.without(front));
        for (const back of xray.intersect(pos.board[victim])) {
            if (!between(from, back).has(front)) continue;
            const frontRole = pos.board.getRole(front)!;
            const backRole = pos.board.getRole(back)!;
            if (backRole === "pawn") continue;
            if (frontRole === "king" || PIECE_VALUE[frontRole] > PIECE_VALUE[backRole]) {
                return "skewer";
            }
            if (backRole === "king" || PIECE_VALUE[backRole] > PIECE_VALUE[frontRole]) {
                return "pin";
            }
        }
    }
    return null;
}

/**
 * A discovered attack: moving one piece opens a line for another piece onto a
 * target, while the moved piece makes a threat of its own (check, capture or
 * an attack on a target). Two threats at once is what makes it win material.
 */
function isDiscoveredAttack(before: Chess, after: Chess, move: Move, mover: Color): boolean {
    if (!isNormal(move)) return false;
    const victim = opposite(mover);
    let opened = false;
    for (const sq of after.board[mover]) {
        if (sq === move.to || !isSlider(after.board.getRole(sq))) continue;
        const piece = after.board.get(sq)!;
        const hadBefore = new Set(attackedPieces(before, sq, victim));
        for (const t of attackedPieces(after, sq, victim)) {
            if (!hadBefore.has(t) && isTarget(after, t, victim, PIECE_VALUE[piece.role])) {
                opened = true;
                break;
            }
        }
        if (opened) break;
    }
    if (!opened) return false;

    const capturedSomething = !!capturedOn(before, move);
    const ownThreat = forkTargets(after, move.to, mover).length > 0;
    const givesCheckItself = attacks(after.board.get(move.to)!, move.to, after.board.occupied).has(
        after.board.kingOf(victim) ?? -1,
    );
    return capturedSomething || ownThreat || givesCheckItself;
}

/**
 * The Lichess theme that best describes `uci` played from `fen`, or null if the
 * move is not a recognisable one-move tactic.
 */
export function moveTheme(fen: string, uci: string): string | null {
    const pos = positionFrom(fen);
    const move = parseUci(uci);
    if (!pos || !move || !isNormal(move) || !pos.isLegal(move)) return null;
    const mover = pos.turn;
    const victim = opposite(mover);

    const captured = capturedOn(pos, move);
    if (captured && captured.role !== "pawn" && isHanging(pos, captured.square, victim)) {
        return "hangingPiece";
    }

    const after = pos.clone();
    after.play(move);

    if (isDiscoveredAttack(pos, after, move, mover)) return "discoveredAttack";
    if (isDoubleAttack(after, move.to, mover)) return "fork";
    return lineTactic(after, move.to, victim);
}

/**
 * Looks for a tactic among the attacker's first `attackerMoves` moves of a line
 * (plies 0, 2, 4, ...). Returns the first theme found and the ply it was on.
 */
export function tacticInLine(
    fen: string,
    pv: string[],
    attackerMoves = 3,
): { theme: string; ply: number } | null {
    const pos = positionFrom(fen);
    if (!pos) return null;
    for (let ply = 0; ply < pv.length && ply < attackerMoves * 2; ply++) {
        const move = parseUci(pv[ply]);
        if (!move || !pos.isLegal(move)) return null;
        if (ply % 2 === 0) {
            const theme = moveTheme(makeFen(pos.toSetup()), pv[ply]);
            if (theme) return { theme, ply };
        }
        pos.play(move);
    }
    return null;
}

/** Whether a line contains a check by the side to move in `fen` within `plies`. */
export function lineHasCheck(fen: string, pv: string[], plies = 8): boolean {
    const pos = positionFrom(fen);
    if (!pos) return false;
    for (let ply = 0; ply < pv.length && ply < plies; ply++) {
        const move = parseUci(pv[ply]);
        if (!move || !pos.isLegal(move)) return false;
        pos.play(move);
        if (ply % 2 === 0 && pos.isCheck()) return true;
    }
    return false;
}

/** Fullmove number from a FEN. */
export function fullmoveOf(fen: string): number {
    return Number(fen.split(" ")[5]) || 1;
}
