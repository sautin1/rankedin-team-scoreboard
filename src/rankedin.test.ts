import { describe, expect, it } from 'vitest';
import { resolveCourtMatch } from './rankedin';
import type { MatchSnapshot } from './types';

function m(id: number, sides: [number[], number[]], status: MatchSnapshot['status'], games: [number, number][] = []): MatchSnapshot {
  return { id, sides, names: ['', ''], games, status };
}

describe('resolveCourtMatch', () => {
  const section = [m(100, [[1], [2]], 'finished', [[11, 6], [11, 9]]), m(101, [[3], [4]], 'scheduled'), m(102, [[2], [1]], 'scheduled')];

  it('finds the Matches tab match by its players, in either order', () => {
    expect(resolveCourtMatch(m(900, [[4], [3]], 'live'), section)).toBe(101);
  });

  it('sends a live rematch to the unfinished match of the same players', () => {
    expect(resolveCourtMatch(m(901, [[1], [2]], 'live'), section)).toBe(102);
  });

  it('sends a finished court match to the match with the same games', () => {
    expect(resolveCourtMatch(m(902, [[1], [2]], 'finished', [[11, 6], [11, 9]]), section)).toBe(100);
  });

  it('skips players the Matches tab does not have', () => {
    expect(resolveCourtMatch(m(903, [[5], [6]], 'live'), section)).toBeUndefined();
  });
});
