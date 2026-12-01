import { Board } from './board';
import { tournaments } from './config';
import { startDemo, startLive, withDemoPlayers } from './sources';
import { Tracker } from './tracker';

const app = document.getElementById('app')!;
const params = new URLSearchParams(location.search);
const slug = params.get('t');
const found = tournaments.find((t) => t.slug === slug);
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
            <a class="open" href="?t=${encodeURIComponent(t.slug)}">${esc(t.name)}</a>
            <div class="dots">${t.teams.map((team) => `<span style="background:${esc(team.color)}" title="${esc(team.name)}"></span>`).join('')}</div>
          </div>
          <div class="links">
            <a href="?t=${encodeURIComponent(t.slug)}&demo=1">Demo</a>
            <a href="${esc(t.url)}" target="_blank" rel="noopener">RankedIn ↗</a>
          </div>
        </div>`).join('')}
    </div>`;
} else {
  document.title = config.name;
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
