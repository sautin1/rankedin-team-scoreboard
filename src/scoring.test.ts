import { describe, expect, it } from 'vitest';
import { matchPoints, type PointRules } from './scoring';
import type { MatchSnapshot } from './types';

const rules: PointRules = {
  format: { gamesToWin: 2, pointsPerGame: 11, decider: 'goldenPoint' },
  walkoverPoints: 22,
  byePoints: 22,
};

function match(games: [number, number][], status: MatchSnapshot['status'] = 'live', firstWon?: boolean): MatchSnapshot {
  return { id: 1, sides: [[1], [2]], names: ['A', 'B'], games, status, firstWon };
}

describe('matchPoints', () => {
  it('counts a regular game as played', () => {
    expect(matchPoints(match([[11, 7]]), rules)).toEqual([11, 7]);
  });

  it('caps a tie-break game at 11 and 10', () => {
    expect(matchPoints(match([[12, 10]]), rules)).toEqual([11, 10]);
    expect(matchPoints(match([[13, 15]]), rules)).toEqual([10, 11]);
  });

  it('keeps both sides at 10 during deuce so lines never drop', () => {
    expect(matchPoints(match([[10, 10]]), rules)).toEqual([10, 10]);
    expect(matchPoints(match([[11, 10]]), rules)).toEqual([10, 10]);
    expect(matchPoints(match([[11, 11]]), rules)).toEqual([10, 10]);
    expect(matchPoints(match([[13, 12]]), rules)).toEqual([10, 10]);
  });

  it('gives at most 22 for a 2-0 win', () => {
    expect(matchPoints(match([[11, 9], [14, 12]], 'finished', true), rules)).toEqual([22, 19]);
  });

  it('adds the golden point to its winner', () => {
    expect(matchPoints(match([[11, 5], [8, 11], [0, 1]]), rules)).toEqual([19, 17]);
    expect(matchPoints(match([[11, 5], [8, 11], [0, 1]], 'finished', false), rules)).toEqual([19, 17]);
  });

  it('counts a golden point typed in as a full game as a single point', () => {
    expect(matchPoints(match([[11, 5], [8, 11], [11, 0]], 'finished', true), rules)).toEqual([20, 16]);
    expect(matchPoints(match([[11, 5], [8, 11], [0, 11]], 'finished', false), rules)).toEqual([19, 17]);
  });

  it('adds the golden point when RankedIn stores no decider game', () => {
    expect(matchPoints(match([[11, 5], [8, 11]], 'finished', true), rules)).toEqual([20, 16]);
  });

  it('plays a full deciding game when the format says so', () => {
    const full = { ...rules, format: { ...rules.format, decider: 'fullGame' as const } };
    expect(matchPoints(match([[11, 5], [8, 11], [11, 9]], 'finished', true), full)).toEqual([30, 25]);
  });

  it('ignores trailing 0-0 games', () => {
    expect(matchPoints(match([[11, 5], [11, 3], [0, 0]], 'finished', true), rules)).toEqual([22, 8]);
  });

  it('counts a result with no game scores as max to the winner and nothing to the loser', () => {
    expect(matchPoints(match([], 'finished', true), rules)).toEqual([22, 0]);
    expect(matchPoints(match([], 'finished', false), rules)).toEqual([0, 22]);
  });

  it('gives walkover points to the winner and nothing to the other side', () => {
    expect(matchPoints(match([], 'cancelled', false), rules)).toEqual([0, 22]);
  });

  it('lets a retired player keep the points played before retiring', () => {
    expect(matchPoints(match([[11, 7], [5, 3]], 'cancelled', true), rules)).toEqual([22, 10]);
    expect(matchPoints(match([[12, 10], [3, 1]], 'cancelled', false), rules)).toEqual([14, 22]);
  });

  it('gives bye points to the player with no opponent', () => {
    const bye: MatchSnapshot = { ...match([], 'bye'), sides: [[1], []] };
    expect(matchPoints(bye, { ...rules, byePoints: 16 })).toEqual([16, 0]);
  });
});
