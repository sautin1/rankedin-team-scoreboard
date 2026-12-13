import { describe, expect, it } from 'vitest';
import { Tracker } from './tracker';
import type { MatchSnapshot, TournamentConfig } from './types';

const config: TournamentConfig = {
  slug: 't',
  name: 'Test',
  rankedinId: 1,
  url: '',
  format: { gamesToWin: 2, pointsPerGame: 11, decider: 'goldenPoint' },
  teams: [
    { id: 'red', name: 'Red', color: '#f00', players: [{ id: 'R1' }, { id: 'R3' }] },
    { id: 'blue', name: 'Blue', color: '#00f', players: [{ id: 'R2' }] },
  ],
};
const ids = new Map([['R1', 1], ['R2', 2], ['R3', 3]]);

function m(id: number, sides: [number[], number[]], games: [number, number][], status: MatchSnapshot['status'], firstWon?: boolean, endedAt?: number): MatchSnapshot {
  return { id, sides, names: ['', ''], games, status, firstWon, endedAt };
}

describe('Tracker', () => {
  it('sums live points of players into their teams', () => {
    const t = new Tracker(config, 0);
    t.setPlayerIds(ids, 0);
    t.ingest([m(1, [[1], [2]], [[3, 2]], 'live'), m(2, [[3], [9]], [[4, 0]], 'live')], 10);
    expect(t.totals.get('red')).toBe(7);
    expect(t.totals.get('blue')).toBe(2);
    expect(t.unknownPlayers.has(9)).toBe(true);
  });

  it('keeps the rallies of a final result when another source has it only as games', () => {
    const t = new Tracker(config, 0);
    t.setPlayerIds(ids, 0);
    t.ingest([m(1, [[1], [2]], [[12, 10], [11, 6]], 'finished', true)], 10);
    t.ingest([m(1, [[1], [2]], [], 'finished', true)], 20);
    expect(t.totals.get('red')).toBe(22);
    expect(t.totals.get('blue')).toBe(16);
  });

  it('does not let a stale live state override a final result', () => {
    const t = new Tracker(config, 0);
    t.setPlayerIds(ids, 0);
    t.ingest([m(1, [[1], [2]], [[11, 2], [11, 3]], 'finished', true)], 10);
    t.ingest([m(1, [[1], [2]], [[11, 2], [5, 3]], 'live')], 20);
    expect(t.totals.get('red')).toBe(22);
    expect(t.finished).toBe(true);
    expect(t.leader).toBe('red');
  });

  it('replaces live points with walkover points when a player retires', () => {
    const t = new Tracker(config, 0);
    t.setPlayerIds(ids, 0);
    t.ingest([m(1, [[1], [2]], [[4, 9]], 'live')], 10);
    t.ingest([m(1, [[1], [2]], [], 'cancelled', false)], 20);
    expect(t.totals.get('red')).toBe(0);
    expect(t.totals.get('blue')).toBe(22);
  });

  it('places finished matches at their end time when seeding the trail', () => {
    const t = new Tracker(config, 1_000_000);
    t.setPlayerIds(ids, 0);
    t.ingest([m(1, [[1], [2]], [[11, 2], [11, 3]], 'finished', true, 500_000)], 1_000_000);
    expect(t.series.get('red')).toEqual([{ t: 440_000, v: 0 }, { t: 500_000, v: 22 }]);
  });

  it('places finished matches without an end time at the start of the trail', () => {
    const t = new Tracker(config, 1_000_000);
    t.setPlayerIds(ids, 0);
    t.ingest([
      m(1, [[1], [2]], [[11, 2], [11, 3]], 'finished', true, 500_000),
      m(2, [[3], [2]], [], 'finished', false),
    ], 1_000_000);
    expect(t.series.get('blue')).toEqual([{ t: 440_000, v: 0 }, { t: 440_000, v: 22 }, { t: 500_000, v: 27 }]);
  });

  it('applies points of matches seen before their players were mapped', () => {
    const t = new Tracker(config, 0);
    t.ingest([m(1, [[1], [2]], [[3, 2]], 'live')], 10);
    t.setPlayerIds(ids, 20);
    expect(t.totals.get('red')).toBe(3);
    expect(t.unknownPlayers.size).toBe(0);
  });

  it('reports the net change of each team since the last check', () => {
    const t = new Tracker(config, 0);
    t.setPlayerIds(ids, 0);
    t.ingest([m(1, [[1], [2]], [[3, 2]], 'live')], 10);
    t.takeGains();
    t.ingest([m(1, [[1], [2]], [[4, 2]], 'live'), m(2, [[3], [9]], [[1, 0]], 'live')], 20);
    expect(t.takeGains()).toEqual(new Map([['red', 2]]));
    t.ingest([m(1, [[1], [2]], [], 'cancelled', false)], 30);
    expect(t.takeGains()).toEqual(new Map([['red', -4], ['blue', 20]]));
    expect(t.takeGains().size).toBe(0);
  });
});
