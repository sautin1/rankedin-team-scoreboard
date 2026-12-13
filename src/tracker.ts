import { matchPoints, maxPerMatch, type PointRules } from './scoring';
import type { MatchSnapshot, TournamentConfig } from './types';

export interface Point {
  t: number;
  v: number;
}

const FINAL = new Set(['finished', 'cancelled', 'bye']);

/**
 * Keeps the latest known state of every match and turns it into team totals
 * and a per-team timeline. Totals are always derived from match states, so
 * any screen that sees the same RankedIn data shows the same numbers.
 */
export class Tracker {
  readonly rules: PointRules;
  readonly matches = new Map<number, MatchSnapshot>();
  readonly series = new Map<string, Point[]>();
  readonly totals = new Map<string, number>();
  /** Players seen in matches who are in no team: numeric id → name. */
  readonly unknownPlayers = new Map<number, string>();

  private playerTeam = new Map<number, string>();
  private gains = new Map<string, number>();
  private contrib = new Map<number, Map<string, number>>();
  private seeded = false;

  constructor(readonly config: TournamentConfig, start: number) {
    const max = maxPerMatch(config.format);
    this.rules = {
      format: config.format,
      walkoverPoints: config.walkoverPoints ?? max,
      byePoints: config.byePoints ?? max,
    };
    for (const team of config.teams) {
      this.totals.set(team.id, 0);
      this.series.set(team.id, [{ t: start, v: 0 }]);
    }
  }

  /** Maps RankedIn ids from the config ("R000…") to the numeric ids used in match data. */
  setPlayerIds(ids: Map<string, number>, now: number): void {
    let changed = false;
    for (const team of this.config.teams) {
      for (const p of team.players) {
        const num = ids.get(p.id) ?? (/^\d+$/.test(p.id) ? Number(p.id) : undefined);
        if (num !== undefined && this.playerTeam.get(num) !== team.id) {
          this.playerTeam.set(num, team.id);
          changed = true;
        }
      }
    }
    if (changed) {
      for (const id of this.playerTeam.keys()) this.unknownPlayers.delete(id);
      for (const m of this.matches.values()) this.apply(m, now);
    }
  }

  /**
   * Merges match states from any source. On the first call finished matches
   * are placed at their estimated end time to rebuild the trail (those without
   * one at its start); afterwards
   * every change is placed at `now`.
   */
  ingest(snapshots: MatchSnapshot[], now: number): void {
    const fresh: MatchSnapshot[] = [];
    for (const s of snapshots) {
      const old = this.matches.get(s.id);
      if (old && FINAL.has(old.status) && !FINAL.has(s.status)) continue;
      if (old && s.status === 'scheduled') continue;
      // The court may still hold the rallies of a result the Matches tab has only as games.
      if (old && FINAL.has(old.status) && old.games.length > 0 && FINAL.has(s.status) && s.games.length === 0 && old.firstWon === s.firstWon) continue;
      this.matches.set(s.id, s);
      fresh.push(s);
    }
    if (!this.seeded) {
      this.seeded = true;
      // Final results without a time go first, at the start of the trail, so the trail
      // ends at the same order as the totals.
      const at = (s: MatchSnapshot) => (!FINAL.has(s.status) ? now : s.endedAt === undefined ? -Infinity : Math.min(s.endedAt, now));
      fresh.sort((a, b) => at(a) - at(b));
      const earliest = Math.min(now, ...fresh.map(at).filter(Number.isFinite));
      let start = earliest - 60_000;
      for (const s of this.series.values()) start = s[0].t = Math.min(s[0].t, start);
      for (const s of fresh) this.apply(s, Math.max(at(s), start));
    } else {
      for (const s of fresh) this.apply(s, now);
    }
  }

  /** Net change of each team's total since the previous call. */
  takeGains(): Map<string, number> {
    const g = this.gains;
    this.gains = new Map();
    for (const [team, d] of g) if (d === 0) g.delete(team);
    return g;
  }

  /** True once every published match has a final result. */
  get finished(): boolean {
    if (this.matches.size === 0) return false;
    for (const m of this.matches.values()) if (!FINAL.has(m.status)) return false;
    return true;
  }

  get hasLive(): boolean {
    for (const m of this.matches.values()) if (m.status === 'live') return true;
    return false;
  }

  /** Team strictly ahead of all others, if any. */
  get leader(): string | undefined {
    let best: string | undefined;
    let bestV = 0;
    let tie = false;
    for (const [id, v] of this.totals) {
      if (v > bestV) {
        best = id;
        bestV = v;
        tie = false;
      } else if (v === bestV) {
        tie = true;
      }
    }
    return tie ? undefined : best;
  }

  private apply(m: MatchSnapshot, t: number): void {
    const pts = matchPoints(m, this.rules);
    const next = new Map<string, number>();
    m.sides.forEach((ids, side) => {
      const teams = new Set<string>();
      for (const id of ids) {
        const team = this.playerTeam.get(id);
        if (team) teams.add(team);
        else this.unknownPlayers.set(id, m.names[side]);
      }
      for (const team of teams) next.set(team, (next.get(team) ?? 0) + pts[side]);
    });

    const prev = this.contrib.get(m.id) ?? new Map<string, number>();
    this.contrib.set(m.id, next);
    for (const team of new Set([...prev.keys(), ...next.keys()])) {
      const delta = (next.get(team) ?? 0) - (prev.get(team) ?? 0);
      if (delta !== 0) this.push(team, t, (this.totals.get(team) ?? 0) + delta);
    }
  }

  private push(team: string, t: number, v: number): void {
    this.gains.set(team, (this.gains.get(team) ?? 0) + v - (this.totals.get(team) ?? 0));
    this.totals.set(team, v);
    const s = this.series.get(team);
    if (!s) return;
    const last = s[s.length - 1];
    s.push({ t: Math.max(t, last.t), v });
  }
}
