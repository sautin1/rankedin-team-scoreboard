import type { MatchSnapshot } from './types';

const API = 'https://api.rankedin.com/v1/tournament';
const LIVE = 'https://live.rankedin.com/api/v1';

/** RankedIn cancellation codes, as mapped by its own court widget. */
const CANCEL_BYE = 1;

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res.json() as Promise<T>;
}

export async function fetchTournamentName(tournamentId: number): Promise<string> {
  const data = await getJson<{ TournamentSidebarModel: { TournamentName: string } }>(`${API}/GetInfoAsync?id=${tournamentId}`);
  return data.TournamentSidebarModel.TournamentName;
}

// --- Matches tab: every match of the tournament with final results ---

interface SectionSide {
  Name: string | null;
  Player1Id: number;
  Player2Id: number;
  Player1Url: string | null;
  Player2Url: string | null;
}

interface SectionGame {
  FirstParticipantScore: number;
  SecondParticipantScore: number;
}

interface SectionMatch {
  Id: number;
  Date: string | null;
  Challenger: SectionSide | null;
  Challenged: SectionSide | null;
  Cancellation: number | null;
  MatchResult: {
    Score: { DetailedScoring: SectionGame[] | null } | null;
    TotalDurationInMinutes: number | null;
    IsFirstParticipantWinner: boolean | null;
    IsPlayed: boolean;
  } | null;
}

export interface SectionResult {
  published: boolean;
  matches: MatchSnapshot[];
  /** RankedIn id ("R000…") → numeric player id, from player profile links. */
  playerIds: Map<string, number>;
}

function sideIds(s: SectionSide | null): number[] {
  return s ? [s.Player1Id, s.Player2Id].filter((id) => id > 0) : [];
}

function rankedinIdFromUrl(url: string | null): string | undefined {
  return url?.match(/\/player\/([A-Z]\d+)/)?.[1];
}

export function parseSectionMatch(m: SectionMatch): MatchSnapshot {
  const sides: [number[], number[]] = [sideIds(m.Challenger), sideIds(m.Challenged)];
  const names: [string, string] = [m.Challenger?.Name ?? '', m.Challenged?.Name ?? ''];
  const r = m.MatchResult;
  const games = (r?.Score?.DetailedScoring ?? [])
    .map((g): [number, number] => [g.FirstParticipantScore, g.SecondParticipantScore])
    .filter(([a, b]) => a > 0 || b > 0);
  // A match recreated in RankedIn loses its date: "0001-01-01T00:00:00".
  const date = m.Date ? new Date(m.Date).getTime() : NaN;
  const start = date > Date.UTC(2000, 0, 1) ? date : undefined;
  const endedAt = start !== undefined ? start + (r?.TotalDurationInMinutes ?? 0) * 60_000 : undefined;
  const firstWon = r?.IsFirstParticipantWinner ?? undefined;

  if (m.Cancellation) {
    const status = m.Cancellation === CANCEL_BYE || sides[0].length === 0 || sides[1].length === 0 ? 'bye' : 'cancelled';
    return { id: m.Id, sides, names, games, status, firstWon, endedAt };
  }
  if (r?.IsPlayed) return { id: m.Id, sides, names, games, status: 'finished', firstWon, endedAt };
  return { id: m.Id, sides, names, games: [], status: 'scheduled' };
}

export async function fetchSection(tournamentId: number): Promise<SectionResult> {
  const data = await getJson<{ Matches: SectionMatch[]; AreMatchesPublished: boolean }>(
    `${API}/GetMatchesSectionAsync?Id=${tournamentId}&LanguageCode=en&IsReadonly=true`,
  );
  const playerIds = new Map<string, number>();
  for (const m of data.Matches) {
    for (const s of [m.Challenger, m.Challenged]) {
      if (!s) continue;
      const r1 = rankedinIdFromUrl(s.Player1Url);
      const r2 = rankedinIdFromUrl(s.Player2Url);
      if (r1 && s.Player1Id) playerIds.set(r1, s.Player1Id);
      if (r2 && s.Player2Id) playerIds.set(r2, s.Player2Id);
    }
  }
  return { published: data.AreMatchesPublished, matches: data.Matches.map(parseSectionMatch), playerIds };
}

// --- Players tab: registered players, available before the draw ---

export interface RegisteredPlayer {
  id: number;
  rankedinId: string;
  name: string;
}

interface PlayerEntry {
  Id: number;
  RankedinId: string | null;
  Name: string;
}

export async function fetchPlayers(tournamentId: number): Promise<RegisteredPlayer[]> {
  const classes = await getJson<{ Id: number }[]>(`${API}/GetPlayersTabAsync?id=${tournamentId}`);
  const players: RegisteredPlayer[] = [];
  for (const c of classes) {
    const data = await getJson<{ Participants: { Participant: { FirstPlayer: PlayerEntry; SecondPlayer: PlayerEntry } }[] }>(
      `${API}/GetPlayersForClassAsync?tournamentId=${tournamentId}&tournamentClassId=${c.Id}&language=en`,
    );
    for (const p of data.Participants) {
      for (const e of [p.Participant.FirstPlayer, p.Participant.SecondPlayer]) {
        if (e && e.Id > 0 && e.RankedinId) players.push({ id: e.Id, rankedinId: e.RankedinId, name: e.Name });
      }
    }
  }
  return players;
}

// --- Courts: live score of the match on each court ---

interface LivePlayer {
  id: number;
  firstName: string | null;
  lastName: string | null;
}

interface LiveScore {
  detailedResult: { firstParticipantScore: number; secondParticipantScore: number }[] | null;
}

interface CourtScoreboard {
  liveMatch: {
    base: { matchId: number; firstParticipant: LivePlayer[]; secondParticipant: LivePlayer[] };
    state: { score: LiveScore | null; matchAction: string | null } | null;
  } | null;
  previousMatch: {
    matchId: number;
    score: LiveScore | null;
    cancellationType: number | null;
    isFirstParticipantWinner: boolean | null;
    firstParticipant: LivePlayer[];
    secondParticipant: LivePlayer[];
  } | null;
}

function liveName(ps: LivePlayer[]): string {
  return ps.map((p) => [p.firstName, p.lastName].filter(Boolean).join(' ')).join(' / ');
}

function liveGames(s: LiveScore | null): [number, number][] {
  return (s?.detailedResult ?? []).map((g): [number, number] => [g.firstParticipantScore, g.secondParticipantScore]);
}

export function parseCourt(c: CourtScoreboard): MatchSnapshot[] {
  const out: MatchSnapshot[] = [];
  const prev = c.previousMatch;
  if (prev) {
    const sides: [number[], number[]] = [prev.firstParticipant.map((p) => p.id), prev.secondParticipant.map((p) => p.id)];
    const names: [string, string] = [liveName(prev.firstParticipant), liveName(prev.secondParticipant)];
    const firstWon = prev.isFirstParticipantWinner ?? undefined;
    const status = prev.cancellationType
      ? prev.cancellationType === CANCEL_BYE ? 'bye' : 'cancelled'
      : 'finished';
    out.push({ id: prev.matchId, sides, names, games: liveGames(prev.score).filter(([a, b]) => a > 0 || b > 0), status, firstWon });
  }
  const live = c.liveMatch;
  if (live?.state) {
    const { base } = live;
    out.push({
      id: base.matchId,
      sides: [base.firstParticipant.map((p) => p.id), base.secondParticipant.map((p) => p.id)],
      names: [liveName(base.firstParticipant), liveName(base.secondParticipant)],
      games: liveGames(live.state.score),
      status: 'live',
    });
  }
  return out;
}

function pairKey(m: MatchSnapshot): string {
  return m.sides.map((ids) => [...ids].sort((a, b) => a - b).join('+')).sort().join(' vs ');
}

const FINAL = new Set(['finished', 'cancelled', 'bye']);

/**
 * Court data numbers matches differently from the Matches tab, so a court
 * match is found in the Matches tab by its players. When the same players
 * meet more than once, a live match goes to their first unfinished match and
 * a finished one to the match with the same games, else the first unfinished.
 * Returns undefined if the Matches tab has no such players yet.
 */
export function resolveCourtMatch(m: MatchSnapshot, section: MatchSnapshot[]): number | undefined {
  const key = pairKey(m);
  const same = section.filter((s) => pairKey(s) === key);
  if (same.length <= 1) return same[0]?.id;
  if (FINAL.has(m.status)) {
    const games = JSON.stringify(m.games);
    const twin = same.find((s) => FINAL.has(s.status) && JSON.stringify(s.games) === games);
    if (twin) return twin.id;
  }
  return (same.find((s) => !FINAL.has(s.status)) ?? same[same.length - 1]).id;
}

export async function fetchCourtIds(tournamentId: number): Promise<number[]> {
  return getJson<number[]>(`${LIVE}/tournament/${tournamentId}/court-ids`);
}

export async function fetchCourt(courtId: number): Promise<MatchSnapshot[]> {
  return parseCourt(await getJson<CourtScoreboard>(`${LIVE}/court/${courtId}/scoreboard`));
}
