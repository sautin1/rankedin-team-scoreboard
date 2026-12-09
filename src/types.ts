export interface MatchFormat {
  /** Games needed to win the match (2 = best of three). */
  gamesToWin: number;
  /** Points needed to win a game (11 for PAR-11). */
  pointsPerGame: number;
  /** How a match is decided when both players are one game short of winning. */
  decider: 'fullGame' | 'goldenPoint';
}

export interface PlayerConfig {
  /** RankedIn player id, e.g. "R000136026" or "F003763505" (from the profile URL). */
  id: string;
  name?: string;
}

export interface TeamConfig {
  id: string;
  name: string;
  color: string;
  /** Path relative to the site root, e.g. "icons/reindeer-red.png". */
  icon?: string;
  players: PlayerConfig[];
}

export interface TournamentConfig {
  /** File name without .json; used in the page URL. */
  slug: string;
  /** Not in the file: loaded from RankedIn at runtime. */
  name?: string;
  rankedinId: number;
  url: string;
  format: MatchFormat;
  /** Points for the winner of a match decided without play (W.O., R, DSQ). Default: max per match. */
  walkoverPoints?: number;
  /** Points for a player who gets a bye. Default: max per match. */
  byePoints?: number;
  /** Visible part of the timeline, minutes. */
  windowMinutes?: number;
  teams: TeamConfig[];
}

export type MatchStatus = 'scheduled' | 'live' | 'finished' | 'cancelled' | 'bye';

/** One match as seen in RankedIn data, reduced to what scoring needs. */
export interface MatchSnapshot {
  id: number;
  /** RankedIn numeric player ids of each side (one per side in singles). */
  sides: [number[], number[]];
  names: [string, string];
  /** Rally points per game, in order; the last one may be in progress. */
  games: [number, number][];
  status: MatchStatus;
  /** Set for finished, cancelled and bye matches. */
  firstWon?: boolean;
  /** Best estimate of when the match ended, ms since epoch. */
  endedAt?: number;
}
