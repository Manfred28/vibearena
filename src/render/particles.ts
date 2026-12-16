import type { SimEventCue, SimSnapshot } from "../sim/types.ts";

export type ParticleKind = "DOT" | "SPARK" | "RING" | "BUBBLE";

interface Particle {
  active: boolean;
  kind: ParticleKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  maxRadius: number;
  life: number;
  maxLife: number;
  color: string;
  alpha: number;
  drag: number;
}

const MAX_PARTICLES = 400;

/**
 * Object-pooled visual particle system (strictly capped at 400 particles).
 * Purely visual; never mutates simulation state.
 */
export class ParticlePool {
  private readonly pool: Particle[];
  private cursor = 0;
  private lastProcessedCueId = 0;
  private visualSeed = 1337;

  constructor() {
    this.pool = Array.from({ length: MAX_PARTICLES }, () => ({
      active: false,
      kind: "DOT",
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      radius: 2,
      maxRadius: 2,
      life: 0,
      maxLife: 1,
      color: "#38bdf8",
      alpha: 1,
      drag: 0.94,
    }));
  }

  reset(): void {
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.pool[i].active = false;
    }
    this.cursor = 0;
    this.lastProcessedCueId = 0;
  }

  private rand(): number {
    // Fast local visual-only LCG so particles never allocate or depend on sim PRNG
    this.visualSeed = (this.visualSeed * 1664525 + 1013904223) >>> 0;
    return this.visualSeed / 4294967296;
  }

  private spawn(params: {
    kind: ParticleKind;
    x: number;
    y: number;
    vx: number;
    vy: number;
    radius: number;
    maxRadius?: number;
    maxLife: number;
    color: string;
    alpha?: number;
    drag?: number;
  }): void {
    const p = this.pool[this.cursor];
    this.cursor = (this.cursor + 1) % MAX_PARTICLES;
    p.active = true;
    p.kind = params.kind;
    p.x = params.x;
    p.y = params.y;
    p.vx = params.vx;
    p.vy = params.vy;
    p.radius = params.radius;
    p.maxRadius = params.maxRadius ?? params.radius;
    p.life = params.maxLife;
    p.maxLife = params.maxLife;
    p.color = params.color;
    p.alpha = params.alpha ?? 0.9;
    p.drag = params.drag ?? 0.93;
  }

  ingestSnapshot(snapshot: SimSnapshot): void {
    // Continuous thruster plumes & corrosive rim bubbles from live creature state
    for (let i = 0; i < snapshot.creatures.length; i++) {
      const c = snapshot.creatures[i];
      if (!c.alive) continue;

      // Corrosive sizzle bubbles around creatures outside safe zone
      if (c.inCorrosiveRim && snapshot.tick % 3 === 0) {
        const ang = this.rand() * Math.PI * 2;
        const r = c.coreRadius * (0.8 + this.rand() * 0.6);
        this.spawn({
          kind: "BUBBLE",
          x: c.x + Math.cos(ang) * r,
          y: c.y + Math.sin(ang) * r,
          vx: (this.rand() - 0.5) * 40,
          vy: (this.rand() - 0.5) * 40,
          radius: 3 + this.rand() * 3.5,
          maxLife: 0.45 + this.rand() * 0.25,
          color: "#fb7185",
          alpha: 0.85,
          drag: 0.92,
        });
      }

      // Jet Flagella bubbles when throttling
      if (Math.abs(c.lastThrottle) > 0.1 || c.lastBoost) {
        for (let o = 0; o < c.organs.length; o++) {
          const org = c.organs[o];
          if (org.mount.organId !== "JET_FLAGELLA" || org.disabledTicks > 0) continue;
          if (snapshot.tick % 2 === 0) {
            const nx = Math.cos(org.worldAngle);
            const ny = Math.sin(org.worldAngle);
            const spread = (this.rand() - 0.5) * 0.45;
            const speed = 95 + this.rand() * 90;
            const cos = Math.cos(spread);
            const sin = Math.sin(spread);
            const dx = nx * cos - ny * sin;
            const dy = nx * sin + ny * cos;
            this.spawn({
              kind: "BUBBLE",
              x: org.worldX + nx * 10,
              y: org.worldY + ny * 10,
              vx: c.vx * 0.25 + dx * speed,
              vy: c.vy * 0.25 + dy * speed,
              radius: 2.5 + this.rand() * 2.5,
              maxLife: 0.32 + this.rand() * 0.18,
              color: "#38bdf8",
              alpha: 0.72,
              drag: 0.9,
            });
          }
        }
      }
    }

    // Discrete event cues
    for (let i = 0; i < snapshot.cues.length; i++) {
      const cue = snapshot.cues[i];
      if (cue.id <= this.lastProcessedCueId && snapshot.tick > 1) continue;
      this.handleCue(cue);
      if (cue.id > this.lastProcessedCueId) {
        this.lastProcessedCueId = cue.id;
      }
    }
    if (snapshot.tick <= 1) {
      this.lastProcessedCueId = 0;
    }
  }

  private handleCue(cue: SimEventCue): void {
    switch (cue.kind) {
      case "COLLISION_THUD": {
        const count = Math.min(8, Math.max(3, Math.round(cue.intensity * 6)));
        for (let i = 0; i < count; i++) {
          const a = this.rand() * Math.PI * 2;
          const spd = 45 + this.rand() * 110 * cue.intensity;
          this.spawn({
            kind: "DOT",
            x: cue.x,
            y: cue.y,
            vx: Math.cos(a) * spd,
            vy: Math.sin(a) * spd,
            radius: 2 + this.rand() * 2.5,
            maxLife: 0.25 + this.rand() * 0.2,
            color: "#cbd5e1",
            alpha: 0.65,
            drag: 0.9,
          });
        }
        break;
      }
      case "SPIKE_HIT": {
        const count = 12;
        for (let i = 0; i < count; i++) {
          const a = this.rand() * Math.PI * 2;
          const spd = 110 + this.rand() * 210 * Math.max(0.6, cue.intensity);
          this.spawn({
            kind: "SPARK",
            x: cue.x,
            y: cue.y,
            vx: Math.cos(a) * spd,
            vy: Math.sin(a) * spd,
            radius: 2.5,
            maxLife: 0.24 + this.rand() * 0.16,
            color: i % 2 === 0 ? "#fef08a" : "#ffffff",
            alpha: 0.95,
            drag: 0.88,
          });
        }
        break;
      }
      case "BUMPER_BOING": {
        this.spawn({
          kind: "RING",
          x: cue.x,
          y: cue.y,
          vx: 0,
          vy: 0,
          radius: 10,
          maxRadius: 48 + cue.intensity * 26,
          maxLife: 0.28,
          color: "#fbbf24",
          alpha: 0.85,
          drag: 1,
        });
        break;
      }
      case "BUMPER_BLAST": {
        this.spawn({
          kind: "RING",
          x: cue.x,
          y: cue.y,
          vx: 0,
          vy: 0,
          radius: 16,
          maxRadius: cue.radius ?? 155,
          maxLife: 0.34,
          color: "#f59e0b",
          alpha: 0.92,
          drag: 1,
        });
        for (let i = 0; i < 14; i++) {
          const a = (i / 14) * Math.PI * 2 + this.rand() * 0.2;
          const spd = 160 + this.rand() * 140;
          this.spawn({
            kind: "BUBBLE",
            x: cue.x,
            y: cue.y,
            vx: Math.cos(a) * spd,
            vy: Math.sin(a) * spd,
            radius: 3 + this.rand() * 2.5,
            maxLife: 0.35,
            color: "#fcd34d",
            alpha: 0.85,
            drag: 0.9,
          });
        }
        break;
      }
      case "JET_BURST": {
        this.spawn({
          kind: "RING",
          x: cue.x,
          y: cue.y,
          vx: 0,
          vy: 0,
          radius: 6,
          maxRadius: 34,
          maxLife: 0.22,
          color: "#38bdf8",
          alpha: 0.75,
          drag: 1,
        });
        for (let i = 0; i < 8; i++) {
          const a = this.rand() * Math.PI * 2;
          const spd = 80 + this.rand() * 140;
          this.spawn({
            kind: "BUBBLE",
            x: cue.x,
            y: cue.y,
            vx: Math.cos(a) * spd,
            vy: Math.sin(a) * spd,
            radius: 2.5 + this.rand() * 3,
            maxLife: 0.32,
            color: "#7dd3fc",
            alpha: 0.85,
            drag: 0.9,
          });
        }
        break;
      }
      case "SPITTER_FIRE":
      case "ACID_HIT": {
        const count = cue.kind === "ACID_HIT" ? 12 : 6;
        for (let i = 0; i < count; i++) {
          const a = this.rand() * Math.PI * 2;
          const spd = 65 + this.rand() * 150;
          this.spawn({
            kind: "BUBBLE",
            x: cue.x,
            y: cue.y,
            vx: Math.cos(a) * spd,
            vy: Math.sin(a) * spd,
            radius: 2.5 + this.rand() * 3.5,
            maxLife: 0.35 + this.rand() * 0.2,
            color: i % 3 === 0 ? "#d9f99d" : "#a3e635",
            alpha: 0.9,
            drag: 0.91,
          });
        }
        break;
      }
      case "HARPOON_LATCH": {
        this.spawn({
          kind: "RING",
          x: cue.x,
          y: cue.y,
          vx: 0,
          vy: 0,
          radius: 8,
          maxRadius: 42,
          maxLife: 0.26,
          color: "#2dd4bf",
          alpha: 0.9,
          drag: 1,
        });
        break;
      }
      case "GRINDER_SHRED": {
        for (let i = 0; i < 6; i++) {
          const a = this.rand() * Math.PI * 2;
          const spd = 90 + this.rand() * 160;
          this.spawn({
            kind: "SPARK",
            x: cue.x,
            y: cue.y,
            vx: Math.cos(a) * spd,
            vy: Math.sin(a) * spd,
            radius: 2,
            maxLife: 0.2 + this.rand() * 0.14,
            color: "#fb7185",
            alpha: 0.9,
            drag: 0.88,
          });
        }
        break;
      }
      case "BLISTER_EXPLODE": {
        this.spawn({
          kind: "RING",
          x: cue.x,
          y: cue.y,
          vx: 0,
          vy: 0,
          radius: 14,
          maxRadius: cue.radius ?? 175,
          maxLife: 0.42,
          color: "#ef4444",
          alpha: 0.95,
          drag: 1,
        });
        this.spawn({
          kind: "RING",
          x: cue.x,
          y: cue.y,
          vx: 0,
          vy: 0,
          radius: 8,
          maxRadius: (cue.radius ?? 175) * 0.65,
          maxLife: 0.28,
          color: "#fca5a5",
          alpha: 0.9,
          drag: 1,
        });
        for (let i = 0; i < 24; i++) {
          const a = this.rand() * Math.PI * 2;
          const spd = 120 + this.rand() * 290;
          this.spawn({
            kind: i % 2 === 0 ? "SPARK" : "DOT",
            x: cue.x,
            y: cue.y,
            vx: Math.cos(a) * spd,
            vy: Math.sin(a) * spd,
            radius: 3 + this.rand() * 4,
            maxLife: 0.35 + this.rand() * 0.3,
            color: i % 3 === 0 ? "#fde047" : "#ef4444",
            alpha: 0.95,
            drag: 0.9,
          });
        }
        break;
      }
      case "CHITIN_BLOCK": {
        for (let i = 0; i < 7; i++) {
          const a = this.rand() * Math.PI * 2;
          const spd = 80 + this.rand() * 140;
          this.spawn({
            kind: "SPARK",
            x: cue.x,
            y: cue.y,
            vx: Math.cos(a) * spd,
            vy: Math.sin(a) * spd,
            radius: 2,
            maxLife: 0.2,
            color: "#e2e8f0",
            alpha: 0.85,
            drag: 0.86,
          });
        }
        break;
      }
      case "CREATURE_KO": {
        this.spawn({
          kind: "RING",
          x: cue.x,
          y: cue.y,
          vx: 0,
          vy: 0,
          radius: 18,
          maxRadius: 140,
          maxLife: 0.55,
          color: cue.color ?? "#38bdf8",
          alpha: 0.95,
          drag: 1,
        });
        for (let i = 0; i < 28; i++) {
          const a = this.rand() * Math.PI * 2;
          const spd = 80 + this.rand() * 240;
          this.spawn({
            kind: i % 2 === 0 ? "BUBBLE" : "DOT",
            x: cue.x,
            y: cue.y,
            vx: Math.cos(a) * spd,
            vy: Math.sin(a) * spd,
            radius: 3 + this.rand() * 5,
            maxLife: 0.55 + this.rand() * 0.4,
            color: i % 3 === 0 ? "#ffffff" : cue.color ?? "#38bdf8",
            alpha: 0.9,
            drag: 0.92,
          });
        }
        break;
      }
      default:
        break;
    }
  }

  update(dt: number): void {
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.pool[i];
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
  }

  render(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.pool[i];
      if (!p.active) continue;
      const t = 1 - p.life / p.maxLife;
      const fade = (1 - t) * p.alpha;

      ctx.globalAlpha = Math.max(0, Math.min(1, fade));

      if (p.kind === "RING") {
        const r = p.radius + (p.maxRadius - p.radius) * (1 - (1 - t) * (1 - t));
        ctx.strokeStyle = p.color;
        ctx.lineWidth = Math.max(1.5, (1 - t) * 5);
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        ctx.stroke();
      } else if (p.kind === "SPARK") {
        ctx.strokeStyle = p.color;
        ctx.lineWidth = p.radius;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - p.vx * 0.032, p.y - p.vy * 0.032);
        ctx.stroke();
      } else if (p.kind === "BUBBLE") {
        const r = p.radius * (0.7 + t * 0.45);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "rgba(255,255,255,0.45)";
        ctx.lineWidth = 0.8;
        ctx.stroke();
      } else {
        const r = p.radius * (1 - t * 0.45);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, Math.max(0.8, r), 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }
}
