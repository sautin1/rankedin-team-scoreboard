import { iconUrl } from './config';
import type { SourceStatus } from './sources';
import type { Point, Tracker } from './tracker';
import type { TeamConfig } from './types';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  decay: number;
  color: string;
  size: number;
}

interface Popup {
  team: string;
  delta: number;
  /** Horizontal offset from the icon centre, so overlapping popups sit side by side. */
  dx: number;
  age: number;
}

const POPUP_LIFE = 1.4;

interface Flake {
  x: number;
  y: number;
  r: number;
  vy: number;
  drift: number;
}

const FONT = '"Mountains of Christmas", "Trebuchet MS", sans-serif';
const UI_FONT = '"Nunito", "Segoe UI", Roboto, sans-serif';

function niceStep(range: number, ticks: number): number {
  const raw = range / ticks;
  const mag = 10 ** Math.floor(Math.log10(raw));
  for (const m of [1, 2, 5, 10]) if (m * mag >= raw) return m * mag;
  return 10 * mag;
}

function hhmm(t: number): string {
  return new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
}

/** Full-screen canvas with one line per team; icons ride the right edge. */
export class Board {
  private ctx: CanvasRenderingContext2D;
  private w = 0;
  private h = 0;
  private icons = new Map<string, HTMLImageElement>();
  private shown = new Map<string, number>();
  private iconY = new Map<string, number>();
  private yMax = 20;
  private particles: Particle[] = [];
  private popups: Popup[] = [];
  private flakes: Flake[] = [];
  private lastLeader: string | undefined;
  private wasFinished = false;
  private showUntil = 0;
  private nextRocket = 0;
  private lastFrame = performance.now();
  private readonly bornAt = Date.now();

  constructor(
    private canvas: HTMLCanvasElement,
    private tracker: Tracker,
    private status: SourceStatus,
    private windowMs: number,
  ) {
    this.ctx = canvas.getContext('2d')!;
    for (const team of tracker.config.teams) {
      this.shown.set(team.id, 0);
      if (team.icon) {
        const img = new Image();
        img.src = iconUrl(team.icon);
        this.icons.set(team.id, img);
      }
    }
    addEventListener('resize', () => this.resize());
    this.resize();
    requestAnimationFrame((t) => this.frame(t));
  }

  private resize(): void {
    const dpr = devicePixelRatio || 1;
    this.w = innerWidth;
    this.h = innerHeight;
    this.canvas.width = this.w * dpr;
    this.canvas.height = this.h * dpr;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.flakes = Array.from({ length: Math.round((this.w * this.h) / 14000) }, () => this.flake(Math.random() * this.h));
  }

  private flake(y: number): Flake {
    return { x: Math.random() * this.w, y, r: 0.8 + Math.random() * 2.2, vy: 15 + Math.random() * 35, drift: Math.random() * Math.PI * 2 };
  }

  private frame(ts: number): void {
    const dt = Math.min(0.1, (ts - this.lastFrame) / 1000);
    this.lastFrame = ts;
    this.update(dt);
    this.draw();
    requestAnimationFrame((t) => this.frame(t));
  }

  // --- state ---

  private layout() {
    const { w, h } = this;
    const icon = Math.max(44, Math.min(110, h * 0.1));
    const panel = Math.max(230, Math.min(w * 0.27, 420));
    return {
      left: Math.max(48, w * 0.045),
      top: h * 0.15,
      bottom: h * 0.9,
      right: w - panel,
      icon,
    };
  }

  private y(v: number): number {
    const { top, bottom } = this.layout();
    return bottom - (v / this.yMax) * (bottom - top);
  }

  private update(dt: number): void {
    const { tracker } = this;
    const k = 1 - Math.exp(-dt * 6);
    let max = 0;
    for (const [id, v] of tracker.totals) {
      const s = this.shown.get(id)! + (v - this.shown.get(id)!) * k;
      this.shown.set(id, Math.abs(s - v) < 0.01 ? v : s);
      max = Math.max(max, v);
    }
    const step = niceStep(Math.max(20, max * 1.15), 5);
    const target = Math.max(20, Math.ceil((max * 1.15) / step) * step);
    this.yMax += (target - this.yMax) * k;

    this.placeIcons(k);
    this.spawnPopups(dt);

    const leader = tracker.leader;
    if (leader !== this.lastLeader && leader && Date.now() - this.bornAt > 3000) {
      const team = this.team(leader);
      this.burst(this.layout().right, this.iconY.get(leader)!, team.color, 90);
    }
    this.lastLeader = leader;

    const finished = tracker.finished;
    if (finished && !this.wasFinished) this.showUntil = Date.now() + 30_000;
    this.wasFinished = finished;
    if (finished && Date.now() > this.nextRocket) {
      const inShow = Date.now() < this.showUntil;
      this.nextRocket = Date.now() + (inShow ? 120 + Math.random() * 250 : 250 + Math.random() * 250);
      const { left, right, top, bottom } = this.layout();
      const colors = tracker.config.teams.map((t) => t.color);
      this.burst(left + Math.random() * (right - left), top + Math.random() * (bottom - top) * 0.6, colors[Math.floor(Math.random() * colors.length)], inShow ? 110 : 70);
    }

    for (const p of this.particles) {
      p.vy += 160 * dt;
      p.vx *= 1 - dt * 0.8;
      p.vy *= 1 - dt * 0.8;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= p.decay * dt;
    }
    this.particles = this.particles.filter((p) => p.life > 0);

    for (const f of this.flakes) {
      f.y += f.vy * dt;
      f.drift += dt;
      f.x += Math.sin(f.drift) * 12 * dt;
      if (f.y > this.h + 5) Object.assign(f, this.flake(-5));
    }
  }

  /** Icon heights follow the lines but are pushed apart so they never overlap. */
  private placeIcons(k: number): void {
    const { top, bottom, icon } = this.layout();
    const gap = icon * 0.92;
    const items = this.tracker.config.teams
      .map((t) => ({ id: t.id, y: this.y(this.shown.get(t.id)!) }))
      .sort((a, b) => a.y - b.y);
    for (let pass = 0; pass < 20; pass++) {
      for (let i = 1; i < items.length; i++) {
        const overlap = gap - (items[i].y - items[i - 1].y);
        if (overlap > 0) {
          items[i - 1].y -= overlap / 2;
          items[i].y += overlap / 2;
        }
      }
      const lo = top + icon * 0.5;
      const hi = bottom - icon * 0.2;
      items.forEach((it) => (it.y = Math.min(hi, Math.max(lo, it.y))));
    }
    for (const it of items) {
      const cur = this.iconY.get(it.id);
      this.iconY.set(it.id, cur === undefined ? it.y : cur + (it.y - cur) * Math.max(k, 0.15));
    }
  }

  /** One popup per team per update, holding the summed change; none for the state on load. */
  private spawnPopups(dt: number): void {
    for (const p of this.popups) p.age += dt;
    this.popups = this.popups.filter((p) => p.age < POPUP_LIFE);
    const gains = this.tracker.takeGains();
    if (!this.status.ready) return;
    const { right, icon } = this.layout();
    const r = icon / 2;
    for (const [team, delta] of gains) {
      const young = this.popups.filter((p) => p.team === team && p.age < 0.5).length;
      const dx = -r * 1.15 - young * this.popupRadius(delta) * 2.1;
      this.popups.push({ team, delta, dx, age: 0 });
      if (delta >= 5) {
        const y = this.iconY.get(team) ?? 0;
        this.burst(right + r * 0.15 + dx, y - r * 0.5, this.team(team).color, 8 + Math.min(delta, 22) * 2);
      }
    }
  }

  private popupRadius(delta: number): number {
    const r = this.layout().icon / 2;
    return r * 0.42 * (1 + (Math.min(Math.abs(delta), 22) / 22) * 0.9);
  }

  private team(id: string): TeamConfig {
    return this.tracker.config.teams.find((t) => t.id === id)!;
  }

  private burst(x: number, y: number, color: string, n: number): void {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = 80 + Math.random() * 320;
      this.particles.push({
        x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v,
        life: 1, decay: 0.45 + Math.random() * 0.5,
        color: Math.random() < 0.2 ? '#ffffff' : color,
        size: 2 + Math.random() * 3,
      });
    }
  }

  // --- drawing ---

  private draw(): void {
    const { ctx, w, h } = this;
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#081129');
    bg.addColorStop(1, '#172b57');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    for (const f of this.flakes) {
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      ctx.fill();
    }

    this.drawHeader();
    this.drawAxes();
    for (const team of this.tracker.config.teams) this.drawLine(team);
    this.drawTies();
    for (const team of this.tracker.config.teams) this.drawIcon(team);
    this.drawPopups();
    this.drawParticles();
    this.drawFooter();
  }

  private drawHeader(): void {
    const { ctx, w, h } = this;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 ${Math.round(h * 0.06)}px ${FONT}`;
    ctx.fillText(this.tracker.config.name ?? '', Math.max(48, w * 0.045), h * 0.07);

    ctx.textAlign = 'right';
    ctx.font = `600 ${Math.round(h * 0.03)}px ${UI_FONT}`;
    const now = Date.now();
    const stale = !this.status.lastOk || now - this.status.lastOk > 15_000;
    let label: string;
    let color: string;
    if (this.tracker.finished) [label, color] = ['Final', '#ffd54f'];
    else if (stale && this.status.error) [label, color] = ['● No connection', '#ef5350'];
    else if (this.tracker.hasLive) [label, color] = ['● Live', '#66bb6a'];
    else [label, color] = ['Waiting for matches', 'rgba(255,255,255,0.6)'];
    ctx.fillStyle = color;
    ctx.fillText(label, w - 32, h * 0.055);
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.font = `500 ${Math.round(h * 0.025)}px ${UI_FONT}`;
    ctx.fillText(hhmm(now), w - 32, h * 0.1);
  }

  private drawAxes(): void {
    const { ctx, h } = this;
    const { left, top, bottom, right } = this.layout();
    const now = Date.now();
    ctx.lineWidth = 1;
    ctx.font = `500 ${Math.round(h * 0.022)}px ${UI_FONT}`;

    const step = niceStep(this.yMax, 5);
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (let v = 0; v <= this.yMax + 0.001; v += step) {
      const y = this.y(v);
      ctx.strokeStyle = v === 0 ? 'rgba(255,255,255,0.35)' : 'rgba(255,255,255,0.08)';
      ctx.beginPath();
      ctx.moveTo(left, y);
      ctx.lineTo(right, y);
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      ctx.fillText(String(Math.round(v)), left - 10, y);
    }

    const minutes = this.windowMs / 60_000;
    const tickMin = [1, 2, 5, 10, 15, 30, 60, 120, 240, 720, 1440].find((m) => minutes / m <= 7) ?? 1440;
    const tickMs = tickMin * 60_000;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (let t = Math.ceil((now - this.windowMs) / tickMs) * tickMs; t <= now; t += tickMs) {
      const x = this.x(t, now);
      ctx.strokeStyle = 'rgba(255,255,255,0.06)';
      ctx.beginPath();
      ctx.moveTo(x, top);
      ctx.lineTo(x, bottom);
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      ctx.fillText(hhmm(t), x, bottom + 10);
    }
  }

  private x(t: number, now: number): number {
    const { left, right } = this.layout();
    return right - ((now - t) / this.windowMs) * (right - left);
  }

  private drawLine(team: TeamConfig): void {
    const { ctx } = this;
    const { left, top, bottom, right } = this.layout();
    const now = Date.now();
    const pts: Point[] = this.tracker.series.get(team.id)!;
    const from = now - this.windowMs;
    let i = pts.length - 1;
    while (i > 0 && pts[i].t > from) i--;

    ctx.save();
    ctx.beginPath();
    ctx.rect(left, top - 20, right - left, bottom - top + 40);
    ctx.clip();
    ctx.beginPath();
    let px = this.x(Math.max(pts[i].t, from - 1), now);
    let py = this.y(pts[i].v);
    ctx.moveTo(Math.max(px, left - 10), py);
    for (let j = i + 1; j < pts.length; j++) {
      // Steps: hold the previous value until the moment it changed.
      px = this.x(pts[j].t, now);
      ctx.lineTo(px, py);
      py = this.y(pts[j].v);
      ctx.lineTo(px, py);
    }
    const tipY = this.y(this.shown.get(team.id)!);
    ctx.lineTo(right, Math.abs(tipY - py) < 1 ? py : tipY);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = team.color;
    ctx.shadowColor = team.color;
    ctx.shadowBlur = 14;
    ctx.lineWidth = Math.max(3, this.h * 0.006);
    ctx.stroke();
    ctx.restore();
  }

  /** Value of a team's trail at time t. */
  private valueAt(team: string, t: number): number {
    const pts = this.tracker.series.get(team)!;
    let lo = 0;
    let hi = pts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (pts[mid].t <= t) lo = mid;
      else hi = mid - 1;
    }
    return pts[lo].v;
  }

  /** Where the lines of several teams coincide, their colours take turns in short dashes. */
  private drawTies(): void {
    const { ctx } = this;
    const { left, right } = this.layout();
    const teams = this.tracker.config.teams;
    const now = Date.now();
    const time = (x: number) => now - ((right - x) / (right - left)) * this.windowMs;
    const dash = Math.max(10, this.h * 0.014);
    ctx.save();
    ctx.lineWidth = Math.max(3, this.h * 0.006);
    for (let x0 = left, k = 0; x0 < right; x0 += dash, k++) {
      const x1 = Math.min(x0 + dash, right);
      const groups = new Map<number, TeamConfig[]>();
      for (const team of teams) {
        const v = this.valueAt(team.id, time(x0));
        if (v !== this.valueAt(team.id, time(x1))) continue;
        const g = groups.get(v);
        if (g) g.push(team);
        else groups.set(v, [team]);
      }
      for (const [v, g] of groups) {
        if (g.length < 2) continue;
        const y = this.y(v);
        ctx.strokeStyle = g[k % g.length].color;
        ctx.beginPath();
        ctx.moveTo(x0, y);
        ctx.lineTo(x1, y);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  private drawIcon(team: TeamConfig): void {
    const { ctx, h } = this;
    const { right, icon } = this.layout();
    const lineY = this.y(this.shown.get(team.id)!);
    const y = this.iconY.get(team.id)!;
    const r = icon / 2;
    const cx = right + r * 0.15;

    if (Math.abs(lineY - y) > 2) {
      ctx.strokeStyle = team.color;
      ctx.globalAlpha = 0.6;
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(right, lineY);
      ctx.lineTo(cx - r * 0.7, y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
    }

    ctx.save();
    ctx.shadowColor = team.color;
    ctx.shadowBlur = 18;
    ctx.fillStyle = '#0d1b3d';
    ctx.strokeStyle = team.color;
    ctx.lineWidth = Math.max(3, r * 0.08);
    ctx.beginPath();
    ctx.arc(cx, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    const img = this.icons.get(team.id);
    if (img?.complete && img.naturalWidth > 0) {
      const s = r * 1.8;
      const ar = img.naturalWidth / img.naturalHeight;
      const [iw, ih] = ar > 1 ? [s, s / ar] : [s * ar, s];
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, y, r * 0.96, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(img, cx - iw / 2, y - ih / 2, iw, ih);
      ctx.restore();
    } else {
      ctx.fillStyle = team.color;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `800 ${Math.round(r)}px ${UI_FONT}`;
      ctx.fillText(team.name.slice(0, 1), cx, y + 1);
    }

    if (this.tracker.finished && this.tracker.leader === team.id) {
      this.drawCrown(cx, y - r * 0.8, r * 1.1);
    }

    const tx = cx + r + 14;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#ffffff';
    ctx.font = `800 ${Math.round(Math.max(26, h * 0.055))}px ${UI_FONT}`;
    ctx.fillText(String(Math.round(this.shown.get(team.id)!)), tx, y + h * 0.006);
    ctx.fillStyle = team.color;
    ctx.font = `700 ${Math.round(Math.max(14, h * 0.026))}px ${UI_FONT}`;
    ctx.fillText(team.name, tx, y + h * 0.038);
  }

  /** "+N" bubbles that rise a little above the icon and fade out. */
  private drawPopups(): void {
    const { ctx } = this;
    const { right, icon } = this.layout();
    const r = icon / 2;
    for (const p of this.popups) {
      const t = p.age / POPUP_LIFE;
      const rise = 1 - (1 - t) ** 3;
      const alpha = t < 0.1 ? t / 0.1 : t > 0.55 ? Math.max(0, (1 - t) / 0.45) : 1;
      const pop = t < 0.12 ? 0.6 + (t / 0.12) * 0.55 : t < 0.22 ? 1.15 - ((t - 0.12) / 0.1) * 0.15 : 1;
      const radius = this.popupRadius(p.delta) * pop;
      const x = right + r * 0.15 + p.dx;
      const y = (this.iconY.get(p.team) ?? 0) - r * 0.5 - rise * r * 1.4;
      const gain = p.delta > 0;
      const color = gain ? this.team(p.team).color : '#8a93a8';

      ctx.save();
      ctx.globalAlpha = alpha * (gain ? 1 : 0.8);
      if (gain) {
        ctx.shadowColor = color;
        ctx.shadowBlur = 16;
      }
      ctx.fillStyle = color;
      ctx.strokeStyle = 'rgba(255,255,255,0.9)';
      ctx.lineWidth = Math.max(2, radius * 0.1);
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const text = `${gain ? '+' : '−'}${Math.abs(p.delta)}`;
      ctx.font = `800 ${Math.round(radius * (text.length > 2 ? 0.8 : 0.95))}px ${UI_FONT}`;
      ctx.fillText(text, x, y + radius * 0.04);
      ctx.restore();
    }
  }

  /** Gold crown centred at (cx, bottom edge y), `w` wide. */
  private drawCrown(cx: number, y: number, w: number): void {
    const { ctx } = this;
    const h = w * 0.6;
    const l = cx - w / 2;
    ctx.save();
    ctx.shadowColor = '#ffd54f';
    ctx.shadowBlur = 16;
    ctx.fillStyle = '#ffca28';
    ctx.strokeStyle = '#ff8f00';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(l, y);
    ctx.lineTo(l, y - h * 0.75);
    ctx.lineTo(l + w * 0.25, y - h * 0.35);
    ctx.lineTo(cx, y - h);
    ctx.lineTo(l + w * 0.75, y - h * 0.35);
    ctx.lineTo(l + w, y - h * 0.75);
    ctx.lineTo(l + w, y);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.shadowBlur = 0;
    for (const [px, py, c] of [[l, y - h * 0.75, '#e53935'], [cx, y - h, '#1e88e5'], [l + w, y - h * 0.75, '#43a047']] as const) {
      ctx.fillStyle = c;
      ctx.beginPath();
      ctx.arc(px, py, w * 0.07, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawParticles(): void {
    const { ctx } = this;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const p of this.particles) {
      ctx.globalAlpha = Math.max(0, p.life);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawFooter(): void {
    const unknown = [...new Set(this.tracker.unknownPlayers.values())].filter(Boolean);
    if (unknown.length === 0) return;
    const { ctx, w, h } = this;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.font = `500 ${Math.round(h * 0.018)}px ${UI_FONT}`;
    ctx.fillStyle = 'rgba(255,183,77,0.85)';
    let text = `Not in any team: ${unknown.join(', ')}`;
    while (ctx.measureText(text).width > w - 64 && text.length > 20) text = text.slice(0, -2);
    ctx.fillText(text, 32, h - 10);
  }
}
