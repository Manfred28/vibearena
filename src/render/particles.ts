import type { EffectId, SimSnapshot } from '../sim/types.ts';

export type ParticleShape = 'CIRCLE' | 'SPARK' | 'RING' | 'BUBBLE';

interface Particle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  endSize: number;
  life: number;
  maxLife: number;
  color: string;
  alpha: number;
  drag: number;
  shape: ParticleShape;
}

interface FloatingCallout {
  active: boolean;
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
}

const MAX_PARTICLES = 400;
const MAX_CALLOUTS = 36;

const RUNE_CALLOUT_LABEL: Partial<Record<EffectId, { text: string; color: string }>> = {
  SHOCKWAVE: { text: 'SHOCKWAVE', color: '#fbbf24' },
  WARD_PULSE: { text: 'WARD', color: '#7dd3fc' },
  SIPHON_TETHER: { text: 'SIPHON', color: '#c084fc' },
  MIASMA_POOL: { text: 'MIASMA', color: '#a3e635' },
  SPAWN_MINIONS: { text: 'SWARM', color: '#f8fafc' },
  ACID_BILE: { text: 'CORRODE', color: '#bef264' },
  SOUL_SHACKLE: { text: 'SHACKLE', color: '#d8b4fe' },
  ARC_TESLA: { text: 'TESLA', color: '#38bdf8' },
};

/**
 * Local visual-only PRNG (Mulberry32) strictly isolated from simulation state.
 */
function createVisualRng(seed = 0x517cc1b7): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Object-pooled renderer-side particle and floating combat callout system.
 * Reads SimSnapshot diffs without ever mutating simulation state.
 */
export class ParticleSystem {
  private readonly particles: Particle[] = [];
  private readonly callouts: FloatingCallout[] = [];
  private cursor = 0;
  private calloutCursor = 0;
  private rng = createVisualRng();
  private lastTick = -1;
  private lastSeed = -1;
  private lastCueId = 0;
  private seenVisualIds = new Set<number>();

  constructor() {
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particles.push({
        active: false,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        size: 2,
        endSize: 0.5,
        life: 0,
        maxLife: 1,
        color: '#ffffff',
        alpha: 1,
        drag: 0.94,
        shape: 'CIRCLE',
      });
    }
    for (let i = 0; i < MAX_CALLOUTS; i++) {
      this.callouts.push({
        active: false,
        x: 0,
        y: 0,
        vy: -26,
        text: '',
        color: '#ffffff',
        life: 0,
        maxLife: 1,
      });
    }
  }

  public reset(): void {
    for (const p of this.particles) p.active = false;
    for (const c of this.callouts) c.active = false;
    this.lastTick = -1;
    this.lastSeed = -1;
    this.lastCueId = 0;
    this.seenVisualIds.clear();
    this.rng = createVisualRng();
  }

  private rand(min: number, max: number): number {
    return min + (max - min) * this.rng();
  }

  private spawn(
    x: number,
    y: number,
    vx: number,
    vy: number,
    size: number,
    endSize: number,
    maxLife: number,
    color: string,
    alpha = 0.9,
    drag = 0.92,
    shape: ParticleShape = 'CIRCLE',
  ): void {
    // Prefer inactive slot, otherwise ring-buffer overwrite oldest slot
    let slot: Particle | null = null;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const idx = (this.cursor + i) % MAX_PARTICLES;
      if (!this.particles[idx].active) {
        slot = this.particles[idx];
        this.cursor = (idx + 1) % MAX_PARTICLES;
        break;
      }
    }
    if (!slot) {
      slot = this.particles[this.cursor];
      this.cursor = (this.cursor + 1) % MAX_PARTICLES;
    }

    slot.active = true;
    slot.x = x;
    slot.y = y;
    slot.vx = vx;
    slot.vy = vy;
    slot.size = size;
    slot.endSize = endSize;
    slot.life = maxLife;
    slot.maxLife = maxLife;
    slot.color = color;
    slot.alpha = alpha;
    slot.drag = drag;
    slot.shape = shape;
  }

  private spawnCallout(x: number, y: number, text: string, color: string, maxLife = 0.85): void {
    let slot: FloatingCallout | null = null;
    for (let i = 0; i < MAX_CALLOUTS; i++) {
      const idx = (this.calloutCursor + i) % MAX_CALLOUTS;
      if (!this.callouts[idx].active) {
        slot = this.callouts[idx];
        this.calloutCursor = (idx + 1) % MAX_CALLOUTS;
        break;
      }
    }
    if (!slot) {
      slot = this.callouts[this.calloutCursor];
      this.calloutCursor = (this.calloutCursor + 1) % MAX_CALLOUTS;
    }

    slot.active = true;
    slot.x = x + this.rand(-8, 8);
    slot.y = y - 14;
    slot.vy = -28;
    slot.text = text;
    slot.color = color;
    slot.life = maxLife;
    slot.maxLife = maxLife;
  }

  public ingestSnapshot(snapshot: Readonly<SimSnapshot>, colorMap: Map<string, string>): void {
    if (snapshot.tick < this.lastTick || snapshot.seed !== this.lastSeed) {
      this.reset();
      this.lastSeed = snapshot.seed;
    }
    if (snapshot.tick === this.lastTick) return;
    this.lastTick = snapshot.tick;

    // 1. Ingest new pure CombatCues
    for (const cue of snapshot.combatCues) {
      if (cue.id <= this.lastCueId) continue;
      this.lastCueId = cue.id;
      const color = colorMap.get(cue.warbandId) ?? '#e2e8f0';

      if (cue.kind === 'UNIT_DEATH') {
        const count = cue.isMinion ? 7 : 18;
        const baseVx = (cue.vx ?? 0) * 0.45;
        const baseVy = (cue.vy ?? 0) * 0.45;
        for (let i = 0; i < count; i++) {
          const a = this.rand(0, Math.PI * 2);
          const spd = this.rand(45, cue.isMinion ? 130 : 210);
          const isCore = i % 3 === 0;
          this.spawn(
            cue.x + Math.cos(a) * this.rand(0, (cue.radius ?? 12) * 0.5),
            cue.y + Math.sin(a) * this.rand(0, (cue.radius ?? 12) * 0.5),
            baseVx + Math.cos(a) * spd,
            baseVy + Math.sin(a) * spd,
            isCore ? 4.2 : this.rand(2.2, 4.5),
            0.4,
            this.rand(0.28, 0.58),
            isCore ? '#fef3c7' : color,
            0.95,
            0.9,
            i % 2 === 0 ? 'SPARK' : 'CIRCLE',
          );
        }
      } else if (cue.kind === 'SHIELD_BLOCK') {
        const baseAngle = cue.angle ?? 0;
        const r = (cue.radius ?? 20) + 4;
        const originX = cue.x + Math.cos(baseAngle) * r;
        const originY = cue.y + Math.sin(baseAngle) * r;
        for (let i = 0; i < 10; i++) {
          const spread = baseAngle + this.rand(-1.05, 1.05);
          const spd = this.rand(85, 220);
          this.spawn(
            originX,
            originY,
            Math.cos(spread) * spd,
            Math.sin(spread) * spd,
            this.rand(2.2, 3.8),
            0.3,
            this.rand(0.16, 0.34),
            i % 2 === 0 ? '#67e8f9' : '#fde047',
            1,
            0.88,
            'SPARK',
          );
        }
        this.spawnCallout(cue.x, cue.y - (cue.radius ?? 20), 'BLOCK', '#67e8f9', 0.65);
      } else if (cue.kind === 'MELEE_HIT') {
        const baseAngle = cue.angle ?? 0;
        for (let i = 0; i < 4; i++) {
          const a = baseAngle + this.rand(-0.9, 0.9);
          const spd = this.rand(50, 125);
          this.spawn(
            cue.x,
            cue.y,
            Math.cos(a) * spd,
            Math.sin(a) * spd,
            2.4,
            0.3,
            this.rand(0.14, 0.24),
            '#f8fafc',
            0.8,
            0.86,
            'SPARK',
          );
        }
      } else if (cue.kind === 'SOUL_SHACKLE') {
        this.spawnCallout(cue.x, cue.y - 16, 'SHACKLED', '#d8b4fe', 0.8);
      } else if (cue.kind === 'TESLA_STUN') {
        this.spawnCallout(cue.x, cue.y - 16, 'STUN', '#38bdf8', 0.72);
      } else if (cue.kind === 'RUNE_FIRE' && cue.effect) {
        const meta = RUNE_CALLOUT_LABEL[cue.effect];
        if (meta) {
          const label = cue.tier === 2 ? `${meta.text} II` : meta.text;
          this.spawnCallout(cue.x, cue.y - (cue.radius ?? 14), label, meta.color, 0.78);
        }
      }
    }

    // 2. Ingest new VisualEvents for radial bursts, acid droplets, tesla sparks
    for (const ev of snapshot.visualEvents) {
      if (this.seenVisualIds.has(ev.id)) continue;
      this.seenVisualIds.add(ev.id);
      const color = colorMap.get(ev.warbandId) ?? '#e2e8f0';

      if (ev.kind === 'SHOCKWAVE' || ev.kind === 'SHOCKWAVE_AFTERSHOCK') {
        const count = ev.kind === 'SHOCKWAVE_AFTERSHOCK' ? 16 : 10;
        for (let i = 0; i < count; i++) {
          const a = (i * Math.PI * 2) / count + this.rand(-0.15, 0.15);
          const spd = this.rand(120, 240);
          this.spawn(
            ev.x + Math.cos(a) * 10,
            ev.y + Math.sin(a) * 10,
            Math.cos(a) * spd,
            Math.sin(a) * spd,
            3.2,
            0.5,
            this.rand(0.24, 0.42),
            ev.kind === 'SHOCKWAVE_AFTERSHOCK' ? '#fbbf24' : color,
            0.85,
            0.88,
            'SPARK',
          );
        }
      } else if (ev.kind === 'ACID_SPLASH') {
        for (let i = 0; i < 12; i++) {
          const a = this.rand(0, Math.PI * 2);
          const spd = this.rand(55, 165);
          this.spawn(
            ev.x,
            ev.y,
            Math.cos(a) * spd,
            Math.sin(a) * spd,
            this.rand(2.4, 4.4),
            0.6,
            this.rand(0.25, 0.48),
            i % 2 === 0 ? '#bef264' : '#84cc16',
            0.92,
            0.9,
            'BUBBLE',
          );
        }
      } else if (ev.kind === 'ARC_TESLA' && ev.points) {
        for (let i = 1; i < ev.points.length; i++) {
          const pt = ev.points[i];
          for (let j = 0; j < 6; j++) {
            const a = this.rand(0, Math.PI * 2);
            const spd = this.rand(65, 175);
            this.spawn(
              pt.x,
              pt.y,
              Math.cos(a) * spd,
              Math.sin(a) * spd,
              2.5,
              0.4,
              this.rand(0.14, 0.28),
              j % 2 === 0 ? '#38bdf8' : '#f0f9ff',
              0.95,
              0.87,
              'SPARK',
            );
          }
        }
      }
    }
    if (this.seenVisualIds.size > 400) {
      const liveIds = new Set(snapshot.visualEvents.map((v) => v.id));
      this.seenVisualIds = liveIds;
    }

    // 3. Ambient projectile trails (sampled gently to keep pool balanced)
    for (const p of snapshot.projectiles) {
      if (this.rng() > 0.55) continue;
      const color = p.kind === 'ACID_BILE' ? '#a3e635' : colorMap.get(p.warbandId) ?? '#93c5fd';
      this.spawn(
        p.x + this.rand(-2, 2),
        p.y + this.rand(-2, 2),
        -p.vx * 0.08 + this.rand(-15, 15),
        -p.vy * 0.08 + this.rand(-15, 15),
        p.kind === 'ACID_BILE' ? 3.2 : 2.3,
        0.4,
        this.rand(0.16, 0.28),
        color,
        0.65,
        0.9,
        p.kind === 'ACID_BILE' ? 'BUBBLE' : 'CIRCLE',
      );
    }

    // 4. Rising bubbles in MIASMA_POOL zones
    for (const h of snapshot.hazards) {
      if (this.rng() > 0.45) continue;
      const r = Math.sqrt(this.rng()) * h.radius * 0.85;
      const a = this.rand(0, Math.PI * 2);
      const color = h.isTier2 ? '#bef264' : colorMap.get(h.warbandId) ?? '#84cc16';
      this.spawn(
        h.x + Math.cos(a) * r,
        h.y + Math.sin(a) * r,
        this.rand(-8, 8),
        this.rand(-24, -10),
        this.rand(2.2, 4.4),
        this.rand(3.8, 6.2),
        this.rand(0.45, 0.8),
        color,
        0.55,
        0.97,
        'BUBBLE',
      );
    }

    // 5. Healing / Siphon motes on units with active tethers
    for (const u of snapshot.units) {
      if (u.tethers.length > 0 && this.rng() < 0.35) {
        const a = this.rand(0, Math.PI * 2);
        this.spawn(
          u.x + Math.cos(a) * u.radius * 0.7,
          u.y + Math.sin(a) * u.radius * 0.7,
          this.rand(-12, 12),
          this.rand(-32, -14),
          2.6,
          0.6,
          this.rand(0.32, 0.55),
          '#34d399',
          0.85,
          0.95,
          'CIRCLE',
        );
      }
    }
  }

  public update(dtSec: number): void {
    const dt = Math.min(0.05, Math.max(0.001, dtSec));
    for (const p of this.particles) {
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      const damp = Math.pow(p.drag, dt * 60);
      p.vx *= damp;
      p.vy *= damp;
    }

    for (const c of this.callouts) {
      if (!c.active) continue;
      c.life -= dt;
      if (c.life <= 0) {
        c.active = false;
        continue;
      }
      c.y += c.vy * dt;
      c.vy *= Math.pow(0.94, dt * 60);
    }
  }

  public renderParticles(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    for (const p of this.particles) {
      if (!p.active) continue;
      const t = 1 - p.life / p.maxLife;
      const curAlpha = p.alpha * (1 - t);
      if (curAlpha <= 0.01) continue;
      const curSize = p.size + (p.endSize - p.size) * t;

      ctx.globalAlpha = curAlpha;
      if (p.shape === 'SPARK') {
        const speed = Math.hypot(p.vx, p.vy) || 1;
        const len = Math.min(14, Math.max(3, speed * 0.06));
        const dx = (p.vx / speed) * len;
        const dy = (p.vy / speed) * len;
        ctx.strokeStyle = p.color;
        ctx.lineWidth = Math.max(1.1, curSize * 0.7);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - dx, p.y - dy);
        ctx.stroke();
      } else if (p.shape === 'BUBBLE') {
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.arc(p.x, p.y, Math.max(0.8, curSize), 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, Math.max(0.6, curSize), 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  public renderCallouts(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    ctx.font = '700 12px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const c of this.callouts) {
      if (!c.active) continue;
      const t = 1 - c.life / c.maxLife;
      const alpha = t < 0.15 ? t / 0.15 : Math.max(0, 1 - (t - 0.15) / 0.85);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = 'rgba(11, 14, 20, 0.85)';
      ctx.fillText(c.text, c.x + 1.2, c.y + 1.2);
      ctx.fillStyle = c.color;
      ctx.fillText(c.text, c.x, c.y);
    }
    ctx.restore();
  }
}
