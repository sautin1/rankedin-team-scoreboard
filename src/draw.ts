import type { DrawPlayer, TournamentConfig } from './types';

/** Players revealed and dealt per step of the draw. */
export const BATCH = 4;

/**
 * Reads the pots from the URL fragment: one digit per draw player (1-based pot number),
 * in draw order. Every pot must hold exactly one player per team.
 */
export function parsePots(code: string, players: number, teams: number): number[] {
  if (!new RegExp(`^[1-9]{${players}}$`).test(code)) throw new Error(`Pots code must be ${players} digits 1–9`);
  const pots = [...code].map((c) => Number(c) - 1);
  const sizes = new Map<number, number>();
  for (const p of pots) sizes.set(p, (sizes.get(p) ?? 0) + 1);
  for (const [p, n] of sizes) if (n !== teams) throw new Error(`Pot ${p + 1} has ${n} players, expected ${teams}`);
  return pots;
}

/** Fisher–Yates shuffle of 0..n-1. */
export function permutation(n: number, rand: () => number): number[] {
  const a = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Team index for every player: each pot is spread over the teams by its own random permutation. */
export function deal(pots: number[], teams: number, rand: () => number): number[] {
  const result: number[] = [];
  const perms = new Map<number, number[]>();
  const used = new Map<number, number>();
  pots.forEach((pot, i) => {
    if (!perms.has(pot)) perms.set(pot, permutation(teams, rand));
    const k = used.get(pot) ?? 0;
    used.set(pot, k + 1);
    result[i] = perms.get(pot)![k];
  });
  return result;
}

export function cryptoRandom(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;
}

/** Team indices as a digit string, one digit per draw player. */
export function encodeTeams(assignment: number[]): string {
  return assignment.join('');
}

export function decodeTeams(code: string, players: number, teams: number): number[] {
  if (!new RegExp(`^\\d{${players}}$`).test(code)) throw new Error(`Teams code must be ${players} digits`);
  const a = [...code].map(Number);
  if (a.some((t) => t >= teams)) throw new Error(`Team index out of range`);
  return a;
}

/** Assignment already written into the config's teams, if every draw player is in one. */
export function assignmentFromConfig(config: TournamentConfig): number[] | undefined {
  const players = config.draw?.players ?? [];
  const team = new Map<string, number>();
  config.teams.forEach((t, i) => t.players.forEach((p) => team.set(p.id, i)));
  const a = players.map((p) => team.get(p.id));
  return players.length > 0 && a.every((t) => t !== undefined) ? (a as number[]) : undefined;
}

/** The config with teams filled from a draw result. */
export function withTeams(config: TournamentConfig, assignment: number[]): TournamentConfig {
  const players: DrawPlayer[] = config.draw?.players ?? [];
  return {
    ...config,
    teams: config.teams.map((team, i) => ({
      ...team,
      players: players.filter((_, j) => assignment[j] === i).map((p) => ({ id: p.id, name: p.name })),
    })),
  };
}
