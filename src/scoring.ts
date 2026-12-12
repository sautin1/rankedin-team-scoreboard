import type { MatchFormat, MatchSnapshot } from './types';

export interface PointRules {
  format: MatchFormat;
  walkoverPoints: number;
  byePoints: number;
}

export function maxPerMatch(format: MatchFormat): number {
  return format.pointsPerGame * format.gamesToWin;
}

/**
 * Team points each side of a match has earned so far, as [first, second].
 *
 * A game gives its winner `pointsPerGame` and the loser their score capped at
 * `pointsPerGame - 1`; while a game is in progress both sides are capped, so
 * a side's points never go down during a match. A golden-point decider gives
 * +1 to its winner. Matches decided without play give the winner the
 * walkover/bye points; the other side keeps the points it played before
 * retiring, if RankedIn has the score, and gets 0 otherwise. A finished match
 * with no game scores gives its winner the max per match and the loser 0.
 */
export function matchPoints(m: MatchSnapshot, rules: PointRules): [number, number] {
  if (m.status === 'scheduled') return [0, 0];
  if (m.status === 'bye' || m.status === 'cancelled') {
    const pts = m.status === 'bye' ? rules.byePoints : rules.walkoverPoints;
    const firstWon = m.firstWon ?? m.sides[1].length === 0;
    const [pa, pb] = m.games.length > 0 ? matchPoints({ ...m, status: 'live' }, rules) : [0, 0];
    return firstWon ? [pts, pb] : [pa, pts];
  }

  const { gamesToWin, pointsPerGame: P, decider } = rules.format;
  const finished = m.status === 'finished';
  // A result typed in as games only ("2:0") has no rallies: count it as a walkover.
  if (finished && m.games.length === 0 && m.firstWon !== undefined) {
    const max = maxPerMatch(rules.format);
    return m.firstWon ? [max, 0] : [0, max];
  }
  let wonA = 0;
  let wonB = 0;
  let pa = 0;
  let pb = 0;
  let deciderPlayed = false;

  for (const [a, b] of m.games) {
    if (wonA >= gamesToWin || wonB >= gamesToWin) break;
    if (decider === 'goldenPoint' && wonA === gamesToWin - 1 && wonB === gamesToWin - 1) {
      deciderPlayed = true;
      if (finished && m.firstWon !== undefined) m.firstWon ? pa++ : pb++;
      else if (a > b) pa++;
      else if (b > a) pb++;
      break;
    }
    let aWon = a >= P && a - b >= 2;
    let bWon = b >= P && b - a >= 2;
    // A finished match may carry a last game typed in by hand without a two-point lead.
    if (finished && !aWon && !bWon && Math.max(a, b) >= P) {
      aWon = a > b;
      bWon = b > a;
    }
    pa += Math.min(a, P - 1) + (aWon ? 1 : 0);
    pb += Math.min(b, P - 1) + (bWon ? 1 : 0);
    if (aWon) wonA++;
    if (bWon) wonB++;
  }

  // RankedIn may record a golden-point match as 2-1 with no third game.
  if (
    finished && !deciderPlayed && decider === 'goldenPoint' && m.firstWon !== undefined &&
    wonA === gamesToWin - 1 && wonB === gamesToWin - 1
  ) {
    m.firstWon ? pa++ : pb++;
  }
  return [pa, pb];
}
