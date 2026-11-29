import type { Color } from "chessops";
import type { ScoreValue } from "@/bindings";
import { formatScore } from "@/utils/score";

/** Formats an engine score from the player's point of view. */
export function evalForPlayer(score: ScoreValue, color: Color): string {
    const sign = color === "white" ? 1 : -1;
    return formatScore({ ...score, value: score.value * sign } as ScoreValue, 1);
}

export function formatSeconds(s: number | null): string {
    if (s == null) return "–";
    if (s < 60) return `${Math.round(s)}s`;
    return `${Math.floor(s / 60)}m ${Math.round(s % 60)}s`;
}
