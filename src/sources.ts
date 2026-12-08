import { fetchCourt, fetchCourtIds, fetchPlayers, fetchSection, resolveCourtMatch } from './rankedin';
import type { Tracker } from './tracker';
import type { MatchSnapshot, TournamentConfig } from './types';

export interface SourceStatus {
  /** Last time every request of a poll succeeded, ms. */
  lastOk?: number;
  error?: string;
  published: boolean;
  /** Set once the state on load has been read; changes after that are news. */
  ready: boolean;
}

const COURT_POLL_MS = 3_000;
const SECTION_POLL_MS = 15_000;
const COURT_IDS_POLL_MS = 60_000;
const PLAYERS_POLL_MS = 300_000;

/** Polls RankedIn: courts for live scores, the Matches tab for final results. */
export function startLive(config: TournamentConfig, tracker: Tracker): SourceStatus {
  const status: SourceStatus = { published: false, ready: false };
  const tid = config.rankedinId;
  const ids = new Map<string, number>();
  let courtIds: number[] = [];
  let sectionMatches: MatchSnapshot[] = [];

  const ok = () => {
    status.lastOk = Date.now();
    status.error = undefined;
  };
  const fail = (e: unknown) => {
    status.error = e instanceof Error ? e.message : String(e);
  };
  const every = (ms: number, fn: () => Promise<void>) => {
    let running = false;
    const tick = async () => {
      if (running) return;
      running = true;
      try {
        await fn();
      } catch (e) {
        fail(e);
      } finally {
        running = false;
      }
    };
    setInterval(tick, ms);
    return tick();
  };

  const players = async () => {
    for (const p of await fetchPlayers(tid)) ids.set(p.rankedinId, p.id);
    tracker.setPlayerIds(ids, Date.now());
  };
  const section = async () => {
    const s = await fetchSection(tid);
    status.published = s.published;
    for (const [r, n] of s.playerIds) ids.set(r, n);
    tracker.setPlayerIds(ids, Date.now());
    sectionMatches = s.matches;
    tracker.ingest(s.matches, Date.now());
    ok();
  };
  const courts = async () => {
    if (courtIds.length === 0) return;
    const results = await Promise.allSettled(courtIds.map(fetchCourt));
    const snaps: MatchSnapshot[] = [];
    for (const r of results) {
      if (r.status === 'rejected') {
        fail(r.reason);
        continue;
      }
      for (const m of r.value) {
        const id = resolveCourtMatch(m, sectionMatches);
        if (id !== undefined) snaps.push({ ...m, id });
      }
    }
    tracker.ingest(snaps, Date.now());
    if (results.every((r) => r.status === 'fulfilled')) ok();
  };

  // Players and final results first, so the trail is rebuilt before live points arrive.
  void (async () => {
    await every(PLAYERS_POLL_MS, players);
    await every(SECTION_POLL_MS, section);
    await every(COURT_IDS_POLL_MS, async () => {
      courtIds = await fetchCourtIds(tid);
    });
    await every(COURT_POLL_MS, courts);
    status.ready = true;
  })();
  return status;
}

/** Gives every team without players four made-up ones, so a demo runs before the draw. */
export function withDemoPlayers(config: TournamentConfig): TournamentConfig {
  return {
    ...config,
    teams: config.teams.map((team) => ({
      ...team,
      players: team.players.length > 0
        ? team.players
        : [1, 2, 3, 4].map((i) => ({ id: `${team.id}-${i}`, name: `${team.name} ${i}` })),
    })),
  };
}

/**
 * Simulated tournament for rehearsals: random rallies on several courts,
 * golden points and the odd walkover, fed through the same tracker.
 */
export function startDemo(config: TournamentConfig, tracker: Tracker, speed = 1, totalMatches = 24): SourceStatus {
  const status: SourceStatus = { published: true, ready: true, lastOk: Date.now() };
  const ids = new Map<string, number>();
  const pool: { id: number; name: string; skill: number }[] = [];
  let next = 1;
  for (const team of config.teams) {
    for (const p of team.players) {
      const id = next++;
      ids.set(p.id, id);
      pool.push({ id, name: p.name ?? p.id, skill: 0.5 + Math.random() });
    }
  }
  tracker.setPlayerIds(ids, Date.now());

  const { gamesToWin, pointsPerGame: P, decider } = config.format;
  const courts = 4;
  const matches: MatchSnapshot[] = [];
  const skill = new Map(pool.map((p) => [p.id, p.skill]));
  let started = 0;

  const startMatch = () => {
    if (started >= totalMatches) return undefined;
    started++;
    const [a, b] = [...pool].sort(() => Math.random() - 0.5);
    const m: MatchSnapshot = { id: started, sides: [[a.id], [b.id]], names: [a.name, b.name], games: [[0, 0]], status: 'live' };
    if (Math.random() < 0.06) {
      m.status = 'cancelled';
      m.games = [];
      m.firstWon = Math.random() < 0.5;
    }
    matches.push(m);
    return m;
  };

  const rally = (m: MatchSnapshot) => {
    const sa = skill.get(m.sides[0][0])!;
    const sb = skill.get(m.sides[1][0])!;
    const g = m.games[m.games.length - 1];
    g[Math.random() < sa / (sa + sb) ? 0 : 1]++;
    const won = m.games.map(([x, y]) => (x >= P && x - y >= 2 ? 0 : y >= P && y - x >= 2 ? 1 : -1));
    const wa = won.filter((w) => w === 0).length;
    const wb = won.filter((w) => w === 1).length;
    const golden = decider === 'goldenPoint' && m.games.length === 2 * gamesToWin - 1;
    if (golden) {
      m.status = 'finished';
      m.firstWon = g[0] > g[1];
    } else if (wa === gamesToWin || wb === gamesToWin) {
      m.status = 'finished';
      m.firstWon = wa === gamesToWin;
    } else if (won[won.length - 1] !== -1) {
      m.games.push([0, 0]);
    }
  };

  const onCourt: (MatchSnapshot | undefined)[] = Array.from({ length: courts }, startMatch);
  const tickCourt = (c: number) => {
    const m = onCourt[c];
    let delay = (700 + Math.random() * 1800) / speed;
    if (!m || m.status !== 'live') {
      onCourt[c] = startMatch();
      delay = 4000 / speed;
    } else {
      rally(m);
    }
    tracker.ingest(matches.map((x) => ({ ...x, games: x.games.map((g): [number, number] => [g[0], g[1]]) })), Date.now());
    status.lastOk = Date.now();
    if (onCourt.some(Boolean)) setTimeout(() => tickCourt(c), delay);
  };
  for (let c = 0; c < courts; c++) setTimeout(() => tickCourt(c), Math.random() * 2000);
  return status;
}
