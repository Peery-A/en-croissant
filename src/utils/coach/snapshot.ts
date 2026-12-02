/**
 * Coach snapshot: a summary of one player's games, mistakes, drills and
 * repertoire, written to disk so Claude can read it and suggest what to work on.
 * Pure functions only; the Tauri side lives in export.ts.
 */
import type { Color } from "chessops";
import type { NormalizedGame } from "@/bindings";
import { effectiveCategory, effectiveTheme, type TrainerBlunder } from "@/utils/trainer/blunders";
import { BLUNDER_CATEGORIES, CATEGORY_INFO } from "@/utils/trainer/classify";
import { isDue, isLearned } from "@/utils/trainer/srs";
import type { TrainerData, TrainerGame } from "@/utils/trainer/store";

export const SNAPSHOT_VERSION = 1;
const DAY_MS = 24 * 60 * 60 * 1000;
const FAST_MOVE_SECONDS = 30;

export type Site = "lichess" | "chesscom";
export type SpeedClass = "bullet" | "blitz" | "rapid" | "classical" | "daily" | "unknown";
type Outcome = "win" | "draw" | "loss";

export interface CoachAccountInput {
    site: Site;
    username: string;
    /** Database file path. */
    db: string;
    games: NormalizedGame[];
    /** Opening name by game id. */
    openings: Record<number, string>;
}

export interface CoachSnapshotInput {
    player: string;
    accounts: CoachAccountInput[];
    trainer: TrainerData | null;
    now: number;
}

export interface Record3 {
    games: number;
    wins: number;
    draws: number;
    losses: number;
    /** Points per game in percent (win 1, draw 0.5). */
    scorePct: number | null;
}

interface PlayedGame {
    key: string;
    site: Site;
    account: string;
    id: number;
    date: number | null;
    color: Color;
    opponent: string;
    opponentElo: number | null;
    elo: number | null;
    outcome: Outcome | null;
    timeControl: string | null;
    speed: SpeedClass;
    opening: string | null;
    url: string | null;
    plies: number | null;
}

export function baseName(path: string): string {
    return path.split(/[\\/]/).pop() ?? path;
}

/** Epoch ms from PGN date "YYYY.MM.DD" and optional time "HH:MM:SS" (UTC). */
export function parseGameDate(date?: string | null, time?: string | null): number | null {
    const m = /^(\d{4})\.(\d{2})\.(\d{2})$/.exec(date ?? "");
    if (!m) return null;
    const t = /^(\d{2}):(\d{2}):(\d{2})/.exec(time ?? "");
    return Date.UTC(
        Number(m[1]),
        Number(m[2]) - 1,
        Number(m[3]),
        t ? Number(t[1]) : 12,
        t ? Number(t[2]) : 0,
        t ? Number(t[3]) : 0,
    );
}

/** Lichess-style speed from a PGN TimeControl tag ("600+5", "1800", "1/86400", "-"). */
export function speedClass(tc?: string | null): SpeedClass {
    if (!tc || tc === "?") return "unknown";
    if (tc === "-" || tc.includes("/")) return "daily";
    const m = /^(\d+)(?:\+(\d+))?$/.exec(tc);
    if (!m) return "unknown";
    const est = Number(m[1]) + 40 * Number(m[2] ?? 0);
    if (est < 180) return "bullet";
    if (est < 480) return "blitz";
    if (est < 1500) return "rapid";
    return "classical";
}

function gameUrl(gameSite: string): string | null {
    return /^https?:\/\//.test(gameSite) ? gameSite : null;
}

function toPlayed(acc: CoachAccountInput, g: NormalizedGame): PlayedGame | null {
    const me = acc.username.toLowerCase();
    let color: Color;
    if (g.white.toLowerCase() === me) color = "white";
    else if (g.black.toLowerCase() === me) color = "black";
    else return null;
    let outcome: Outcome | null = null;
    if (g.result === "1/2-1/2") outcome = "draw";
    else if (g.result === "1-0") outcome = color === "white" ? "win" : "loss";
    else if (g.result === "0-1") outcome = color === "black" ? "win" : "loss";
    return {
        key: `${baseName(acc.db)}::${g.id}`,
        site: acc.site,
        account: acc.username,
        id: g.id,
        date: parseGameDate(g.date, g.time),
        color,
        opponent: color === "white" ? g.black : g.white,
        opponentElo: (color === "white" ? g.black_elo : g.white_elo) ?? null,
        elo: (color === "white" ? g.white_elo : g.black_elo) ?? null,
        outcome,
        timeControl: g.time_control ?? null,
        speed: speedClass(g.time_control),
        opening: acc.openings[g.id] ?? null,
        url: gameUrl(g.site),
        plies: g.ply_count ?? null,
    };
}

export function record(games: { outcome: Outcome | null }[]): Record3 {
    const r = { games: 0, wins: 0, draws: 0, losses: 0 };
    for (const g of games) {
        if (!g.outcome) continue;
        r.games++;
        if (g.outcome === "win") r.wins++;
        else if (g.outcome === "draw") r.draws++;
        else r.losses++;
    }
    return {
        ...r,
        scorePct: r.games ? round(((r.wins + r.draws / 2) / r.games) * 100) : null,
    };
}

function round(n: number, digits = 1): number {
    const f = 10 ** digits;
    return Math.round(n * f) / f;
}

function avg(values: (number | null)[]): number | null {
    const v = values.filter((x): x is number => x != null);
    return v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : null;
}

function inWindow(date: number | null, now: number, fromDays: number, toDays = 0): boolean {
    if (date == null) return false;
    return date > now - fromDays * DAY_MS && date <= now - toDays * DAY_MS;
}

function groupBy<T>(items: T[], key: (t: T) => string): Map<string, T[]> {
    const map = new Map<string, T[]>();
    for (const item of items) {
        const k = key(item);
        const list = map.get(k);
        if (list) list.push(item);
        else map.set(k, [item]);
    }
    return map;
}

/** "Sicilian Defense: Najdorf Variation, English Attack" -> "Sicilian Defense". */
export function openingFamily(name: string | null): string {
    if (!name) return "Unknown";
    return name.split(":")[0].trim();
}

function ratingAt(sorted: PlayedGame[], at: number): number | null {
    let rating: number | null = null;
    for (const g of sorted) {
        if (g.date == null || g.date > at) break;
        if (g.elo != null) rating = g.elo;
    }
    return rating;
}

function monthKey(ms: number): string {
    const d = new Date(ms);
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

function buildRatings(games: PlayedGame[], now: number) {
    const groups = groupBy(
        games.filter((g) => g.date != null && g.speed !== "unknown"),
        (g) => `${g.site}|${g.account}|${g.speed}`,
    );
    const out = [];
    for (const list of groups.values()) {
        const sorted = [...list].sort((a, b) => a.date! - b.date!);
        const rated = sorted.filter((g) => g.elo != null);
        if (!rated.length) continue;
        const monthly = new Map<string, number>();
        for (const g of rated) monthly.set(monthKey(g.date!), g.elo!);
        const recentMonths = [...monthly.entries()].slice(-12);
        out.push({
            site: sorted[0].site,
            account: sorted[0].account,
            speed: sorted[0].speed,
            games: sorted.length,
            lastPlayed: new Date(sorted[sorted.length - 1].date!).toISOString().slice(0, 10),
            current: rated[rated.length - 1].elo,
            days30Ago: ratingAt(sorted, now - 30 * DAY_MS),
            days90Ago: ratingAt(sorted, now - 90 * DAY_MS),
            peak: Math.max(...rated.map((g) => g.elo!)),
            monthlyLast: recentMonths.map(([month, rating]) => ({ month, rating })),
            last30Days: record(sorted.filter((g) => inWindow(g.date, now, 30))),
            previous30Days: record(sorted.filter((g) => inWindow(g.date, now, 60, 30))),
        });
    }
    return out.sort((a, b) => b.games - a.games);
}

function buildOpenings(
    games: PlayedGame[],
    now: number,
    mistakesByGame: Map<string, number>,
    color: Color,
) {
    const mine = games.filter((g) => g.color === color);
    const families = [...groupBy(mine, (g) => openingFamily(g.opening)).entries()]
        .map(([family, list]) => {
            const analyzed = list.filter((g) => mistakesByGame.has(g.key));
            const mistakes = analyzed.reduce((s, g) => s + (mistakesByGame.get(g.key) ?? 0), 0);
            return {
                family,
                allTime: record(list),
                last90Days: record(list.filter((g) => inWindow(g.date, now, 90))),
                avgOpponentElo: avg(list.map((g) => g.opponentElo)),
                analyzedGames: analyzed.length,
                mistakesPerGame: analyzed.length ? round(mistakes / analyzed.length, 2) : null,
                variations: [...groupBy(list, (g) => g.opening ?? "Unknown").entries()]
                    .map(([name, vs]) => ({ name, ...record(vs) }))
                    .sort((a, b) => b.games - a.games)
                    .slice(0, 5),
            };
        })
        .sort((a, b) => b.allTime.games - a.allTime.games);
    return families.slice(0, 15);
}

interface MistakeRow {
    b: TrainerBlunder;
    tg: TrainerGame;
    played: PlayedGame | null;
    date: number | null;
}

function moveNumber(b: TrainerBlunder): number {
    return Number.parseInt(b.moveLabel, 10) || 0;
}

function mistakeStats(gameCount: number, rows: MistakeRow[]) {
    const per = (n: number) => (gameCount ? round(n / gameCount, 2) : null);
    const timed = rows.filter((r) => r.b.timeSpent != null);
    const byCause = BLUNDER_CATEGORIES.map((c) => {
        const count = rows.filter((r) => effectiveCategory(r.b) === c).length;
        return { cause: c, label: CATEGORY_INFO[c].label, count, perGame: per(count) };
    }).filter((c) => c.count > 0);
    const phase = (lo: number, hi: number) => {
        const count = rows.filter((r) => moveNumber(r.b) >= lo && moveNumber(r.b) <= hi).length;
        return { count, perGame: per(count) };
    };
    return {
        analyzedGames: gameCount,
        mistakes: rows.length,
        mistakesPerGame: per(rows.length),
        avgWinChanceDrop: rows.length
            ? round(rows.reduce((s, r) => s + r.b.winDrop, 0) / rows.length)
            : null,
        fastMovePct: timed.length
            ? round(
                  (timed.filter((r) => (r.b.timeSpent ?? 0) < FAST_MOVE_SECONDS).length /
                      timed.length) *
                      100,
              )
            : null,
        byPhase: {
            opening_1_12: phase(1, 12),
            middlegame_13_30: phase(13, 30),
            late_31_plus: phase(31, 9999),
        },
        byCause: byCause.sort((a, b) => b.count - a.count),
    };
}

function buildDrills(rows: MistakeRow[], trainer: TrainerData, now: number) {
    const stat = (list: MistakeRow[]) => {
        const cards = list.map((r) => trainer.cards[r.b.id]).filter((c) => !!c);
        const attempts = cards.reduce((s, c) => s + c.attempts, 0);
        const correct = cards.reduce((s, c) => s + c.correct, 0);
        return {
            mistakes: list.length,
            drilled: cards.filter((c) => c.attempts > 0).length,
            attempts,
            accuracyPct: attempts ? round((correct / attempts) * 100) : null,
            learned: list.filter((r) => isLearned(trainer.cards[r.b.id])).length,
            dueNow: list.filter((r) => isDue(trainer.cards[r.b.id], now)).length,
        };
    };
    const lastReviewed = Math.max(
        0,
        ...Object.values(trainer.cards).map((c) => c.lastReviewed ?? 0),
    );
    return {
        ...stat(rows),
        lastDrillDate: lastReviewed ? new Date(lastReviewed).toISOString().slice(0, 10) : null,
        byCause: [...groupBy(rows, (r) => effectiveCategory(r.b)).entries()]
            .map(([cause, list]) => ({ cause, ...stat(list) }))
            .sort((a, b) => b.mistakes - a.mistakes),
    };
}

function buildRepertoire(trainerGames: { tg: TrainerGame; played: PlayedGame | null }[]) {
    const checked = trainerGames.filter(
        (x) => x.tg.deviation && x.tg.deviation.kind !== "not_applicable",
    );
    const counts = { you: 0, opponent: 0, end_of_prep: 0, in_book: 0 };
    for (const x of checked) counts[x.tg.deviation!.kind as keyof typeof counts]++;
    const recurring = (kind: string, limit: number) =>
        [
            ...groupBy(
                checked.filter((x) => x.tg.deviation!.kind === kind),
                (x) => `${x.tg.userColor}|${x.tg.deviation!.fen}|${x.tg.deviation!.played}`,
            ).values(),
        ]
            .map((list) => {
                const d = list[0].tg.deviation!;
                const dates = list.map((x) => x.played?.date ?? null).filter((t) => t != null);
                return {
                    color: list[0].tg.userColor,
                    count: list.length,
                    move: moveLabelFromPly(d.ply, d.played),
                    played: d.played,
                    repertoireMoves: d.expected,
                    fen: d.fen,
                    opening: list[0].played?.opening ?? null,
                    lastSeen: dates.length
                        ? new Date(Math.max(...dates)).toISOString().slice(0, 10)
                        : null,
                };
            })
            .sort((a, b) => b.count - a.count)
            .slice(0, limit);
    return {
        gamesChecked: checked.length,
        counts,
        youLeftRepertoire: recurring("you", 15),
        opponentLeftRepertoire: recurring("opponent", 10),
        prepRanOut: recurring("end_of_prep", 10),
    };
}

function moveLabelFromPly(ply: number, san: string | null): string {
    const n = Math.floor(ply / 2) + 1;
    return `${n}${ply % 2 === 0 ? "." : "..."} ${san ?? ""}`.trim();
}

function isoDate(ms: number | null): string | null {
    return ms == null ? null : new Date(ms).toISOString().slice(0, 10);
}

export function buildSnapshot({ player, accounts, trainer, now }: CoachSnapshotInput) {
    const games: PlayedGame[] = [];
    for (const acc of accounts) {
        for (const g of acc.games) {
            const p = toPlayed(acc, g);
            if (p) games.push(p);
        }
    }
    const byKey = new Map(games.map((g) => [g.key, g]));
    const accountDbs = new Map(accounts.map((a) => [baseName(a.db), a.username.toLowerCase()]));

    // Trainer games that belong to this player's accounts.
    const trainerGames = Object.values(trainer?.games ?? {})
        .filter((tg) => {
            const user = accountDbs.get(baseName(tg.db));
            if (!user) return false;
            const name = tg.userColor === "white" ? tg.game.white : tg.game.black;
            return name.toLowerCase() === user;
        })
        .map((tg) => ({ tg, played: byKey.get(`${baseName(tg.db)}::${tg.game.id}`) ?? null }));
    const analyzed = trainerGames.filter((x) => x.tg.blunders);
    const rows: MistakeRow[] = analyzed.flatMap(({ tg, played }) =>
        tg.blunders!.map((b) => ({
            b,
            tg,
            played,
            date: played?.date ?? parseGameDate(tg.game.date, tg.game.time),
        })),
    );
    const gameDate = (x: { tg: TrainerGame; played: PlayedGame | null }) =>
        x.played?.date ?? parseGameDate(x.tg.game.date, x.tg.game.time);
    const mistakesByGame = new Map(
        analyzed.map((x) => [`${baseName(x.tg.db)}::${x.tg.game.id}`, x.tg.blunders!.length]),
    );
    const periodStats = (from: number, to = 0) => {
        const gs = analyzed.filter((x) => inWindow(gameDate(x), now, from, to));
        const keys = new Set(gs.map((x) => x.tg.key));
        return mistakeStats(
            gs.length,
            rows.filter((r) => keys.has(r.tg.key)),
        );
    };

    const sortedGames = [...games].sort((a, b) => (b.date ?? 0) - (a.date ?? 0));
    const dated = games.filter((g) => g.date != null).map((g) => g.date!);

    return {
        snapshotVersion: SNAPSHOT_VERSION,
        generatedAt: new Date(now).toISOString(),
        player,
        notes: [
            "Only games played on the accounts listed under `accounts` are included.",
            "Mistakes come from the Trainer engine pass (win-chance drop >= the threshold set in Trainer Settings); only analyzed games have mistake data.",
            "Periods count back from generatedAt by game date.",
            "fastMovePct: share of mistakes played in under 30 seconds (from %clk comments).",
        ],
        accounts: accounts.map((a) => ({
            site: a.site,
            username: a.username,
            database: baseName(a.db),
            games: games.filter((g) => g.account === a.username && g.site === a.site).length,
        })),
        totals: {
            games: games.length,
            firstGame: dated.length ? isoDate(Math.min(...dated)) : null,
            lastGame: dated.length ? isoDate(Math.max(...dated)) : null,
            allTime: record(games),
            last30Days: record(games.filter((g) => inWindow(g.date, now, 30))),
            previous30Days: record(games.filter((g) => inWindow(g.date, now, 60, 30))),
            byColor: {
                white: record(games.filter((g) => g.color === "white")),
                black: record(games.filter((g) => g.color === "black")),
            },
            bySpeed: [...groupBy(games, (g) => g.speed).entries()].map(([speed, list]) => ({
                speed,
                ...record(list),
            })),
        },
        ratings: buildRatings(games, now),
        openings: {
            white: buildOpenings(games, now, mistakesByGame, "white"),
            black: buildOpenings(games, now, mistakesByGame, "black"),
        },
        mistakes: {
            allTime: mistakeStats(analyzed.length, rows),
            last30Days: periodStats(30),
            previous30Days: periodStats(60, 30),
            last90Days: periodStats(90),
        },
        drills: trainer ? buildDrills(rows, trainer, now) : null,
        repertoire: buildRepertoire(trainerGames),
        recentGames: sortedGames.slice(0, 40).map((g) => ({
            date: isoDate(g.date),
            site: g.site,
            account: g.account,
            color: g.color,
            result: g.outcome,
            opponent: g.opponent,
            opponentElo: g.opponentElo,
            elo: g.elo,
            timeControl: g.timeControl,
            speed: g.speed,
            opening: g.opening,
            moves: g.plies != null ? Math.ceil(g.plies / 2) : null,
            mistakes: mistakesByGame.get(g.key) ?? null,
            url: g.url,
        })),
        recentMistakes: [...rows]
            .sort((a, b) => (b.date ?? 0) - (a.date ?? 0) || a.b.ply - b.b.ply)
            .slice(0, 200)
            .map(({ b, tg, played, date }) => {
                const card = trainer?.cards[b.id];
                return {
                    date: isoDate(date),
                    color: b.userColor,
                    opponent:
                        played?.opponent ??
                        (tg.userColor === "white" ? tg.game.black : tg.game.white),
                    opening: played?.opening ?? null,
                    url: played?.url ?? null,
                    move: b.moveLabel,
                    fen: b.fen,
                    played: b.playedSan,
                    best: b.bestSan,
                    bestLine: b.bestLineSan.slice(0, 8).join(" "),
                    cause: effectiveCategory(b),
                    theme: effectiveTheme(b),
                    winChanceDrop: round(b.winDrop),
                    secondsSpent: b.timeSpent,
                    drill: card
                        ? { box: card.box, attempts: card.attempts, correct: card.correct }
                        : null,
                };
            }),
    };
}

export type CoachSnapshot = ReturnType<typeof buildSnapshot>;

function fmtRecord(r: Record3): string {
    if (!r.games) return "no games";
    return `${r.games} games, +${r.wins} =${r.draws} -${r.losses} (${r.scorePct}%)`;
}

function fmt(n: number | null | undefined, suffix = ""): string {
    return n == null ? "–" : `${n}${suffix}`;
}

/** Short human-readable version of the snapshot. */
export function snapshotMarkdown(s: CoachSnapshot): string {
    const lines: string[] = [];
    const add = (...l: string[]) => lines.push(...l);
    add(
        `# Coach snapshot: ${s.player}`,
        "",
        `Generated ${s.generatedAt}. Full data in coach-snapshot.json.`,
        "",
    );
    add("## Accounts", "");
    for (const a of s.accounts) add(`- ${a.username} (${a.site}): ${a.games} games`);
    add("", "## Results", "");
    add(`- All time: ${fmtRecord(s.totals.allTime)}`);
    add(`- Last 30 days: ${fmtRecord(s.totals.last30Days)}`);
    add(`- Previous 30 days: ${fmtRecord(s.totals.previous30Days)}`);
    add(`- As White: ${fmtRecord(s.totals.byColor.white)}`);
    add(`- As Black: ${fmtRecord(s.totals.byColor.black)}`);
    add(
        "",
        "## Ratings",
        "",
        "| Account | Speed | Games | Now | 30 days ago | 90 days ago | Peak |",
        "|---|---|---|---|---|---|---|",
    );
    for (const r of s.ratings) {
        add(
            `| ${r.account} (${r.site}) | ${r.speed} | ${r.games} | ${fmt(r.current)} | ${fmt(r.days30Ago)} | ${fmt(r.days90Ago)} | ${r.peak} |`,
        );
    }
    const m = s.mistakes;
    add(
        "",
        "## Mistakes (analyzed games)",
        "",
        "| Period | Games | Mistakes/game | Fast moves | Opening/game | Middlegame/game | Late/game |",
        "|---|---|---|---|---|---|---|",
    );
    for (const [label, st] of [
        ["Last 30 days", m.last30Days],
        ["Previous 30 days", m.previous30Days],
        ["Last 90 days", m.last90Days],
        ["All time", m.allTime],
    ] as const) {
        add(
            `| ${label} | ${st.analyzedGames} | ${fmt(st.mistakesPerGame)} | ${fmt(st.fastMovePct, "%")} | ${fmt(st.byPhase.opening_1_12.perGame)} | ${fmt(st.byPhase.middlegame_13_30.perGame)} | ${fmt(st.byPhase.late_31_plus.perGame)} |`,
        );
    }
    add(
        "",
        "### Causes per game",
        "",
        "| Cause | All time | Last 30 days | Previous 30 days |",
        "|---|---|---|---|",
    );
    for (const c of m.allTime.byCause) {
        const l30 = m.last30Days.byCause.find((x) => x.cause === c.cause);
        const p30 = m.previous30Days.byCause.find((x) => x.cause === c.cause);
        add(
            `| ${c.label} | ${fmt(c.perGame)} (${c.count}) | ${fmt(l30?.perGame ?? (m.last30Days.analyzedGames ? 0 : null))} | ${fmt(p30?.perGame ?? (m.previous30Days.analyzedGames ? 0 : null))} |`,
        );
    }
    if (s.drills) {
        const d = s.drills;
        add(
            "",
            "## Drills",
            "",
            `- ${d.drilled} of ${d.mistakes} mistakes drilled, accuracy ${fmt(d.accuracyPct, "%")}, ${d.learned} learned, ${d.dueNow} due now. Last drill: ${d.lastDrillDate ?? "never"}.`,
        );
    }
    for (const color of ["white", "black"] as const) {
        add(
            "",
            `## Openings as ${color === "white" ? "White" : "Black"}`,
            "",
            "| Opening | Games | Score | Last 90 days | Mistakes/game |",
            "|---|---|---|---|---|",
        );
        for (const o of s.openings[color].slice(0, 8)) {
            add(
                `| ${o.family} | ${o.allTime.games} | ${fmt(o.allTime.scorePct, "%")} | ${fmtRecord(o.last90Days)} | ${fmt(o.mistakesPerGame)} |`,
            );
        }
    }
    const r = s.repertoire;
    add(
        "",
        "## Repertoire",
        "",
        `- ${r.gamesChecked} games checked: you left ${r.counts.you}, opponent left ${r.counts.opponent}, prep ran out ${r.counts.end_of_prep}, in book ${r.counts.in_book}.`,
    );
    for (const d of r.youLeftRepertoire.slice(0, 5)) {
        add(
            `- You played ${d.move} (${d.color}) ${d.count}x; repertoire: ${d.repertoireMoves.join(", ")}`,
        );
    }
    add("");
    return lines.join("\n");
}
