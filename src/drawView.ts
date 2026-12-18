import { iconUrl } from './config';
import { BATCH, cryptoRandom, deal, decodeTeams, encodeTeams, parsePots, permutation, assignmentFromConfig } from './draw';
import { fetchTournamentName } from './rankedin';
import type { DrawPlayer, TournamentConfig } from './types';

const FLICKER_START_MS = 3000;
const BETWEEN_MS = 1500;
/** Pause before the last card of a group: the drum has nothing else to light. */
const LAST_MS = 400;
const FLICKER_MS = 200;
/** How long a picked card holds its team colour before it flies. */
const LOCK_MS = 700;
const FLIGHT_MS = 900;

interface Saved {
  assignment: number[];
  /** Batches already dealt. */
  done: number;
  /** Dealt players in the order they arrived, so rosters keep it after a reload. */
  order?: number[];
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function esc(s: string): string {
  return s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
}

function load(key: string): Saved | undefined {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as Saved) : undefined;
  } catch {
    return undefined;
  }
}

function save(key: string, s: Saved): void {
  try {
    localStorage.setItem(key, JSON.stringify(s));
  } catch {
    // The draw still runs; it just won't survive a reload.
  }
}

/**
 * Pre-tournament draw: a drum of team colours turns over each group of four players in seeding order on the left
 * and fly one by one into the team cells on the right. The whole result is dealt up front
 * from the pots in the URL fragment (#k=…); the animation only reveals it.
 */
export function startDraw(app: HTMLElement, config: TournamentConfig, params: URLSearchParams): void {
  const players = config.draw?.players ?? [];
  const teams = config.teams;
  const batches = Math.ceil(players.length / BATCH);
  const potsCode = new URLSearchParams(location.hash.slice(1)).get('k') ?? '';

  let pots: number[] | undefined;
  let fixed: number[] | undefined;
  try {
    if (players.length === 0) throw new Error('No draw players in the config');
    if (potsCode) pots = parsePots(potsCode, players.length, teams.length);
    const teamsCode = params.get('teams');
    fixed = teamsCode ? decodeTeams(teamsCode, players.length, teams.length) : assignmentFromConfig(config);
    if (!pots && !fixed) throw new Error('No pots in the link');
  } catch (e) {
    app.innerHTML = `<div class="list"><h1>Draw</h1><p>${esc((e as Error).message)}</p></div>`;
    return;
  }

  const key = `draw:${config.slug}:${potsCode}`;
  let state: Saved;
  const fresh = (): Saved => ({ assignment: deal(pots!, teams.length, cryptoRandom), done: 0 });
  const stored = pots ? load(key) : undefined;
  if (fixed && !(stored && stored.done >= batches && encodeTeams(stored.assignment) === encodeTeams(fixed))) {
    state = { assignment: fixed, done: batches };
  } else {
    state = stored && stored.assignment.length === players.length ? stored : fresh();
  }
  if (pots) save(key, state);

  app.innerHTML = `
    <div class="draw">
      <h1 class="draw-title"></h1>
      <div class="draw-body">
        <aside class="draw-queue"><div class="draw-slots"></div></aside>
        <main class="draw-grid">
          ${teams.map((t) => `
            <section class="draw-team" style="--c:${esc(t.color)}">
              <div class="draw-team-head">
                ${t.icon ? `<img src="${esc(iconUrl(t.icon))}" alt="">` : ''}
                <span>${esc(t.name)}</span>
              </div>
              <ol class="draw-roster"></ol>
            </section>`).join('')}
        </main>
      </div>
      <div class="draw-actions">
        <a class="draw-btn" data-act="board" target="_blank" rel="noopener">Scoreboard ↗</a>
        <button class="draw-btn" data-act="copy">Copy link</button>
        ${pots ? '<button class="draw-btn" data-act="new">New draw</button>' : ''}
      </div>
      <div class="draw-toast"></div>
    </div>`;

  const root = app.querySelector<HTMLElement>('.draw')!;
  const slots = root.querySelector<HTMLElement>('.draw-slots')!;
  const grid = root.querySelector<HTMLElement>('.draw-grid')!;
  const rosters = [...root.querySelectorAll<HTMLOListElement>('.draw-roster')];
  const toast = root.querySelector<HTMLElement>('.draw-toast')!;
  const boardLink = root.querySelector<HTMLAnchorElement>('[data-act=board]')!;
  const copyBtn = root.querySelector<HTMLButtonElement>('[data-act=copy]')!;
  const newBtn = root.querySelector<HTMLButtonElement>('[data-act=new]');
  const title = root.querySelector<HTMLElement>('.draw-title')!;
  const loadName = () =>
    fetchTournamentName(config.rankedinId).then(
      (name) => {
        title.textContent = name;
        document.title = `${name} · Draw`;
      },
      () => setTimeout(loadName, 10_000),
    );
  void loadName();

  let busy = false;
  let shown = false;
  /** Bumped on reset so a running animation stops touching the page. */
  let epoch = 0;

  function row(p: DrawPlayer, index: number): HTMLLIElement {
    const li = document.createElement('li');
    li.dataset.index = String(index);
    li.innerHTML = `<span class="name">${esc(p.name)}</span><span class="seed">${esc(p.seed ?? '')}</span>`;
    return li;
  }

  /** Adds a player row to the end of their team. */
  function place(index: number): HTMLLIElement {
    const li = row(players[index], index);
    rosters[state.assignment[index]].append(li);
    return li;
  }

  function card(index: number): HTMLElement {
    const el = document.createElement('div');
    el.className = 'draw-card';
    el.innerHTML = `<span class="name">${esc(players[index].name)}</span><span class="seed">${esc(players[index].seed ?? '')}</span>`;
    return el;
  }

  function setSlot(el: HTMLElement, slot: number): void {
    el.style.top = `${slot * (100 / BATCH)}%`;
  }

  function batchIndices(b: number): number[] {
    return Array.from({ length: BATCH }, (_, i) => b * BATCH + i).filter((i) => i < players.length);
  }

  function showBatch(animate: boolean): void {
    slots.innerHTML = '';
    batchIndices(state.done).forEach((index, slot) => {
      const el = card(index);
      el.dataset.index = String(index);
      setSlot(el, slot);
      if (animate) {
        el.classList.add('below');
        el.style.transitionDelay = `${slot * 90}ms`;
        requestAnimationFrame(() => requestAnimationFrame(() => el.classList.remove('below')));
        setTimeout(() => (el.style.transitionDelay = ''), 1200);
      }
      slots.append(el);
    });
    shown = true;
  }

  /**
   * Re-rasterizes the team grid. Chrome on Intel/Mesa GPUs (the organizer's laptop) sometimes leaves
   * coloured specks in the grid while a card flies or a row flashes; a fresh raster wipes them.
   */
  function repaintGrid(): void {
    grid.style.opacity = '0.999';
    requestAnimationFrame(() => requestAnimationFrame(() => (grid.style.opacity = '')));
  }

  async function fly(el: HTMLElement, index: number): Promise<void> {
    const li = place(index);
    li.classList.add('pending');
    const from = el.getBoundingClientRect();
    const to = li.getBoundingClientRect();
    const scale = to.height / from.height;
    const team = teams[state.assignment[index]];
    el.style.setProperty('--c', team.color);
    el.classList.remove('lit');
    el.classList.add('picked');
    await sleep(LOCK_MS);
    document.body.append(el);
    Object.assign(el.style, { position: 'fixed', left: `${from.left}px`, top: `${from.top}px`, width: `${from.width}px`, height: `${from.height}px`, margin: '0' });
    el.classList.add('flying');
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        el.style.transform = `translate(${to.left - from.left}px, ${to.top - from.top + (to.height - from.height) / 2}px) scale(${scale})`;
        el.style.opacity = '0';
      }),
    );
    await sleep(FLIGHT_MS);
    el.remove();
    li.classList.remove('pending');
    li.addEventListener('animationend', repaintGrid, { once: true });
    li.classList.add('arrived');
    repaintGrid();
  }

  async function dealBatch(): Promise<void> {
    const my = epoch;
    busy = true;
    let cards = [...slots.querySelectorAll<HTMLElement>('.draw-card')];
    const order = permutation(cards.length, Math.random);
    // A drum of team colours turns down the slots: each step every colour moves one slot lower
    // and the next colour of the drum lights up the top slot. Picked cards leave gaps, the drum keeps turning.
    const flickering = { on: true };
    const flicker = async () => {
      for (let step = Math.floor(Math.random() * teams.length); flickering.on && my === epoch; step++) {
        for (const c of cards) {
          const slot = Number(c.dataset.index) % BATCH;
          c.style.setProperty('--c', teams[(((step - slot) % teams.length) + teams.length) % teams.length].color);
          c.classList.add('lit');
        }
        await sleep(FLICKER_MS);
      }
    };
    void flicker();
    await sleep(FLICKER_START_MS);
    const queue = order.map((i) => cards[i]);
    const arrived: number[] = [];
    for (const el of queue) {
      if (my !== epoch) return;
      cards = cards.filter((c) => c !== el);
      const index = Number(el.dataset.index);
      await fly(el, index);
      arrived.push(index);
      if (cards.length > 0) await sleep(cards.length > 1 ? BETWEEN_MS : LAST_MS);
    }
    flickering.on = false;
    if (my !== epoch) return;
    state.done++;
    state.order = [...(state.order ?? []), ...arrived];
    save(key, state);
    shown = false;
    busy = false;
    if (state.done >= batches) {
      await sleep(1000);
      if (my === epoch) finish(true);
    }
  }

  function scoreboardUrl(): string {
    return `${location.origin}${location.pathname}?t=${encodeURIComponent(config.slug)}&teams=${encodeTeams(state.assignment)}`;
  }

  function finish(animate: boolean): void {
    const code = encodeTeams(state.assignment);
    history.replaceState(null, '', `?t=${encodeURIComponent(config.slug)}&draw=1&teams=${code}${location.hash}`);
    boardLink.href = scoreboardUrl();
    root.classList.toggle('instant', !animate);
    root.classList.add('final');
  }

  function render(): void {
    for (const r of rosters) r.innerHTML = '';
    slots.innerHTML = '';
    shown = false;
    root.classList.remove('final');
    const dealt = Math.min(Math.min(state.done, batches) * BATCH, players.length);
    const order = state.order?.length === dealt ? state.order : Array.from({ length: dealt }, (_, i) => i);
    for (const i of order) place(i);
    if (state.done >= batches) finish(false);
    else showBatch(true);
  }

  let toastTimer = 0;
  function say(text: string): void {
    toast.textContent = text;
    toast.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toast.classList.remove('on'), 3000);
  }

  function restart(): void {
    epoch++;
    busy = false;
    for (const el of document.querySelectorAll('body > .draw-card')) el.remove();
    state = fresh();
    save(key, state);
    history.replaceState(null, '', `?t=${encodeURIComponent(config.slug)}&draw=1${location.hash}`);
    render();
  }

  let resetArmed = 0;
  addEventListener('keydown', (e) => {
    if (e.code === 'Space') {
      e.preventDefault();
      if (busy || state.done >= batches) return;
      if (!shown) showBatch(true);
      else void dealBatch();
    } else if (e.code === 'KeyR' && pots && state.done < batches) {
      if (Date.now() - resetArmed < 3000) {
        resetArmed = 0;
        toast.classList.remove('on');
        restart();
      } else {
        resetArmed = Date.now();
        say('Press R again to start the draw over');
      }
    }
  });
  addEventListener('keyup', (e) => {
    if (e.code === 'Space') e.preventDefault();
  });

  copyBtn.addEventListener('click', () => {
    copyBtn.blur();
    navigator.clipboard.writeText(scoreboardUrl()).then(
      () => say('Scoreboard link copied'),
      () => say(scoreboardUrl()),
    );
  });
  boardLink.addEventListener('click', () => boardLink.blur());
  let newArmed = 0;
  newBtn?.addEventListener('click', () => {
    newBtn.blur();
    if (Date.now() - newArmed < 3000) {
      newArmed = 0;
      newBtn.textContent = 'New draw';
      restart();
    } else {
      newArmed = Date.now();
      newBtn.textContent = 'Click again to confirm';
      setTimeout(() => {
        if (newArmed && Date.now() - newArmed >= 3000) newBtn.textContent = 'New draw';
      }, 3050);
    }
  });

  root.addEventListener('dblclick', (e) => {
    if ((e.target as HTMLElement).closest('.draw-actions')) return;
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen();
  });

  render();
}
