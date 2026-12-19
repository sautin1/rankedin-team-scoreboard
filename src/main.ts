import { Board } from './board';
import { tournaments } from './config';
import { assignmentFromConfig, decodeTeams, withTeams } from './draw';
import { startDraw } from './drawView';
import { fetchTournamentName } from './rankedin';
import { startDemo, startLive, withDemoPlayers } from './sources';
import { Tracker } from './tracker';

const app = document.getElementById('app')!;
const params = new URLSearchParams(location.search);
const slug = params.get('t');
let found = tournaments.find((t) => t.slug === slug);
// A draw result passed in the link fills the teams until it is written into the config.
const teamsCode = params.get('teams');
if (found?.draw && teamsCode && !params.has('draw')) {
  try {
    found = withTeams(found, decodeTeams(teamsCode, found.draw.players.length, found.teams.length));
  } catch {
    // Malformed link: fall back to the config's own teams.
  }
}
const config = found && params.has('demo') ? withDemoPlayers(found) : found;

function esc(s: string): string {
  return s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
}

if (!config) {
  document.title = 'Team Scoreboard';
  app.innerHTML = `
    <div class="list">
      <h1>Team Scoreboard</h1>
      <p>Pick a tournament.</p>
      ${tournaments.map((t) => `
        <div class="card">
          <div>
            <a class="open" data-tid="${t.rankedinId}" href="?t=${encodeURIComponent(t.slug)}">${esc(t.slug)}</a>
            <div class="dots">${t.teams.map((team) => `<span style="background:${esc(team.color)}" title="${esc(team.name)}"></span>`).join('')}</div>
          </div>
          <div class="links">
            ${assignmentFromConfig(t) ? `<a href="?t=${encodeURIComponent(t.slug)}&draw=1">Teams</a>` : ''}
            <a href="?t=${encodeURIComponent(t.slug)}&demo=1">Demo</a>
            <a href="${esc(t.url)}" target="_blank" rel="noopener">RankedIn ↗</a>
          </div>
        </div>`).join('')}
    </div>`;
  for (const a of app.querySelectorAll<HTMLAnchorElement>('a[data-tid]')) {
    fetchTournamentName(Number(a.dataset.tid)).then((name) => (a.textContent = name), () => {});
  }
} else if (params.has('draw')) {
  startDraw(app, config, params);
} else {
  // The name lives in RankedIn; retry until it loads so the header is never left empty.
  const loadName = () =>
    fetchTournamentName(config.rankedinId).then(
      (name) => {
        config.name = name;
        document.title = name;
      },
      () => setTimeout(loadName, 10_000),
    );
  void loadName();
  const now = Date.now();
  const demo = params.has('demo');
  const windowMinutes = Number(params.get('window')) || config.windowMinutes || 30;
  const tracker = new Tracker(config, now - windowMinutes * 60_000);
  const status = demo
    ? startDemo(config, tracker, Number(params.get('speed')) || 1, Number(params.get('matches')) || 24)
    : startLive(config, tracker);
  const canvas = document.createElement('canvas');
  canvas.className = 'board';
  app.append(canvas);
  new Board(canvas, tracker, status, windowMinutes * 60_000);
  canvas.addEventListener('dblclick', () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen();
  });
}
