import { ORGAN_SPECS, SIM_CONFIG } from "../config.ts";
import type { SimEventCue, SimSnapshot } from "../sim/types.ts";

export type ParticleKind = "DOT" | "SPARK" | "RING" | "INWARD_RING" | "BUBBLE" | "GLINT" | "ICHOR";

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
  lineWidth: number;
}

interface FloatingCallout {
  active: boolean;
  x: number;
  y: number;
  vy: number;
  offsetX: number;
  offsetY: number;
  anchorCreatureId: number | null;
  borderColor: string | null;
  damageAccum: number; // >0 for damage number callouts so rapid multi-hits merge cleanly
  text: string;
  color: string;
  life: number;
  maxLife: number;
  scale: number;
}

interface TrackedCreatureMeta {
  x: number;
  y: number;
  color: string;
  name: string;
  isLocal: boolean;
  coreRadius: number;
}

interface WhipPoint {
  x: number;
  y: number;
  speed: number;
}

interface WhipTrail {
  color: string;
  points: WhipPoint[];
  lastSeenTick: number;
}

interface WakePoint {
  x: number;
  y: number;
  ang: number;
  tick: number;
}

const MAX_PARTICLES = 480;
const MAX_CALLOUTS = 36;
const MAX_WHIP_POINTS = 10;
const MAX_WAKE_POINTS = 28;

/**
 * Object-pooled visual particle, whip-arc motion smear & floating callout system.
 * Purely visual; never mutates simulation state.
 */
export class ParticlePool {
  private readonly pool: Particle[];
  private readonly callouts: FloatingCallout[];
  private readonly whipTrails = new Map<string, WhipTrail>();
  private readonly wakeTrails = new Map<number, WakePoint[]>();
  private readonly trackedCreatures = new Map<number, TrackedCreatureMeta>();
  private cursor = 0;
  private calloutCursor = 0;
  private lastProcessedCueId = 0;
  private lastSnapshotTick = -1;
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
      lineWidth: 4,
    }));
    this.callouts = Array.from({ length: MAX_CALLOUTS }, () => ({
      active: false,
      x: 0,
      y: 0,
      vy: -24,
      offsetX: 0,
      offsetY: -24,
      anchorCreatureId: null,
      borderColor: null,
      damageAccum: 0,
      text: "",
      color: "#ffffff",
      life: 0,
      maxLife: 1.25,
      scale: 1,
    }));
  }

  reset(): void {
    for (let i = 0; i < MAX_PARTICLES; i++) this.pool[i].active = false;
    for (let i = 0; i < MAX_CALLOUTS; i++) this.callouts[i].active = false;
    this.whipTrails.clear();
    this.wakeTrails.clear();
    this.trackedCreatures.clear();
    this.cursor = 0;
    this.calloutCursor = 0;
    this.lastProcessedCueId = 0;
    this.lastSnapshotTick = -1;
  }

  private rand(): number {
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
    lineWidth?: number;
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
    p.alpha = params.alpha ?? 0.92;
    p.drag = params.drag ?? 0.93;
    p.lineWidth = params.lineWidth ?? 4.5;
  }

  private spawnCallout(
    x: number,
    y: number,
    text: string,
    color: string,
    scale = 1,
    opts?: {
      anchorCreatureId?: number;
      borderColor?: string;
      maxLife?: number;
      damageNumber?: number;
    }
  ): void {
    const anchorId = opts?.anchorCreatureId ?? null;
    const dmgNum = opts?.damageNumber ?? 0;

    // Coalesce rapid sequential damage hits on the same creature so numbers stay readable
    if (anchorId !== null && dmgNum > 0) {
      for (let i = 0; i < MAX_CALLOUTS; i++) {
        const existing = this.callouts[i];
        if (
          existing.active &&
          existing.anchorCreatureId === anchorId &&
          existing.damageAccum > 0 &&
          existing.maxLife - existing.life < 0.24
        ) {
          existing.damageAccum += dmgNum;
          const total = Math.round(existing.damageAccum);
          const isHeavy = total >= 18;
          existing.text = isHeavy ? `-${total}!` : `-${total}`;
          if (isHeavy) {
            existing.color = "#fbbf24";
            existing.scale = Math.max(existing.scale, 1.12);
          }
          existing.life = existing.maxLife;
          return;
        }
      }
    }

    const tracked = anchorId !== null ? this.trackedCreatures.get(anchorId) : undefined;
    const baseX = tracked ? tracked.x : x;
    const baseY = tracked ? tracked.y - tracked.coreRadius - 14 : y;
    const jitterX = (this.rand() - 0.5) * 18;
    let cx = baseX + jitterX;
    let cy = baseY;

    for (let pass = 0; pass < 6; pass++) {
      let overlapped = false;
      for (let i = 0; i < MAX_CALLOUTS; i++) {
        const other = this.callouts[i];
        if (!other.active) continue;
        if (Math.abs(other.x - cx) < 62 && Math.abs(other.y - cy) < 22) {
          cy -= 22;
          overlapped = true;
          break;
        }
      }
      if (!overlapped) break;
    }

    const life = opts?.maxLife ?? (dmgNum > 0 ? 1.12 : 1.48);
    const c = this.callouts[this.calloutCursor];
    this.calloutCursor = (this.calloutCursor + 1) % MAX_CALLOUTS;
    c.active = true;
    c.x = cx;
    c.y = cy;
    c.vy = dmgNum > 0 ? -26 : -18;
    c.anchorCreatureId = anchorId;
    c.offsetX = tracked ? cx - tracked.x : 0;
    c.offsetY = tracked ? cy - tracked.y : 0;
    c.borderColor = opts?.borderColor ?? tracked?.color ?? null;
    c.damageAccum = dmgNum;
    c.text = text;
    c.color = color;
    c.life = life;
    c.maxLife = life;
    c.scale = scale;
  }

  ingestSnapshot(snapshot: SimSnapshot, localCreatureId?: number): void {
    const isNewTick = snapshot.tick !== this.lastSnapshotTick;
    this.lastSnapshotTick = snapshot.tick;

    for (let i = 0; i < snapshot.creatures.length; i++) {
      const c = snapshot.creatures[i];
      const isLocal = localCreatureId !== undefined ? c.id === localCreatureId : c.isPlayer;
      this.trackedCreatures.set(c.id, {
        x: c.x,
        y: c.y,
        color: c.color,
        name: c.name,
        isLocal,
        coreRadius: c.coreRadius,
      });
      if (!c.alive) continue;

      // Subtle hydrodynamic swim wake bubbles behind fast-gliding creatures
      const swimSpeed = Math.hypot(c.vx, c.vy);
      if (isNewTick && swimSpeed > 135 && snapshot.tick % 5 === 0) {
        const backX = -c.vx / swimSpeed;
        const backY = -c.vy / swimSpeed;
        const side = (this.rand() - 0.5) * c.coreRadius * 1.1;
        this.spawn({
          kind: "BUBBLE",
          x: c.x + backX * c.coreRadius * 0.9 - backY * side,
          y: c.y + backY * c.coreRadius * 0.9 + backX * side,
          vx: backX * 28 + (this.rand() - 0.5) * 20,
          vy: backY * 28 + (this.rand() - 0.5) * 20,
          radius: 1.8 + this.rand() * 1.8,
          maxLife: 0.46 + this.rand() * 0.18,
          color: isLocal ? "#bae6fd" : c.color,
          alpha: 0.36,
          drag: 0.93,
        });
      }

      // Abyssal Current bubbles when riding the outer current
      if (c.inAbyssalCurrent && snapshot.tick % 4 === 0) {
        const ang = this.rand() * Math.PI * 2;
        const r = c.coreRadius * (0.85 + this.rand() * 0.65);
        this.spawn({
          kind: "BUBBLE",
          x: c.x + Math.cos(ang) * r,
          y: c.y + Math.sin(ang) * r,
          vx: -c.x * 0.06 + (this.rand() - 0.5) * 40,
          vy: -c.y * 0.06 + (this.rand() - 0.5) * 40,
          radius: 2.5 + this.rand() * 3,
          maxLife: 0.42 + this.rand() * 0.2,
          color: "#2dd4bf",
          alpha: 0.68,
          drag: 0.92,
        });
      }

      // Supercharge / Apex Surge ambient motes
      if ((c.superchargeTicks > 0 || c.apexSurgeTicks > 0) && snapshot.tick % 3 === 0) {
        const ang = this.rand() * Math.PI * 2;
        const r = c.coreRadius * (0.7 + this.rand() * 0.8);
        this.spawn({
          kind: "SPARK",
          x: c.x + Math.cos(ang) * r,
          y: c.y + Math.sin(ang) * r,
          vx: -c.vx * 0.2 + (this.rand() - 0.5) * 60,
          vy: -c.vy * 0.2 + (this.rand() - 0.5) * 60,
          radius: 2.5,
          maxLife: 0.3,
          color: c.apexSurgeTicks > 0 ? "#fbbf24" : "#34d399",
          alpha: 0.88,
          drag: 0.9,
        });
      }

      // Soft Hydro-Disrupt ambient electric static sparks
      if (c.hydroDisruptTicks > 0 && snapshot.tick % 4 === 0) {
        const ang = this.rand() * Math.PI * 2;
        const r = c.coreRadius * (0.75 + this.rand() * 0.65);
        this.spawn({
          kind: "SPARK",
          x: c.x + Math.cos(ang) * r,
          y: c.y + Math.sin(ang) * r,
          vx: (this.rand() - 0.5) * 110,
          vy: (this.rand() - 0.5) * 110,
          radius: 2.2,
          maxLife: 0.2,
          color: this.rand() > 0.4 ? "#818cf8" : "#e0e7ff",
          alpha: 0.9,
          drag: 0.86,
        });
      }

      for (let o = 0; o < c.organs.length; o++) {
        const org = c.organs[o];
        if (org.severed || org.disabledTicks > 0) continue;

        // Whip-Arc Motion Smear tracking whenever organ tipSpeed exceeds 260 px/s!
        if (isNewTick) {
          const key = `${c.id}:${org.node.nodeId}`;
          const isWhipWeapon =
            org.node.organId === "BONE_SPIKE" ||
            org.node.organId === "BUMPER_SAC" ||
            org.node.organId === "GRINDER_MAW" ||
            org.node.depth >= 2;
          if (isWhipWeapon && org.tipSpeed >= SIM_CONFIG.whipTrailSpeedThreshold) {
            const tipOffset =
              org.node.organId === "BONE_SPIKE" ? 18 : org.radius * 0.7;
            const tx = org.worldX + Math.cos(org.worldAngle) * tipOffset;
            const ty = org.worldY + Math.sin(org.worldAngle) * tipOffset;
            let trail = this.whipTrails.get(key);
            if (!trail) {
              trail = {
                color: org.superheated
                  ? "#38bdf8"
                  : org.node.organId === "BONE_SPIKE"
                  ? isLocal
                    ? "#67e8f9"
                    : "#fde047"
                  : ORGAN_SPECS[org.node.organId].accentColor,
                points: [],
                lastSeenTick: snapshot.tick,
              };
              this.whipTrails.set(key, trail);
            }
            trail.color = org.superheated
              ? "#38bdf8"
              : org.node.organId === "BONE_SPIKE"
              ? isLocal
                ? "#67e8f9"
                : "#fde047"
              : ORGAN_SPECS[org.node.organId].accentColor;
            trail.lastSeenTick = snapshot.tick;
            trail.points.push({ x: tx, y: ty, speed: org.tipSpeed });
            if (trail.points.length > MAX_WHIP_POINTS) {
              trail.points.shift();
            }
          }
        }

        // Superheated Lance blazing plasma trail
        if (org.superheated && snapshot.tick % 2 === 0) {
          this.spawn({
            kind: "SPARK",
            x: org.worldX + Math.cos(org.worldAngle) * 14,
            y: org.worldY + Math.sin(org.worldAngle) * 14,
            vx: -c.vx * 0.25 + (this.rand() - 0.5) * 80,
            vy: -c.vy * 0.25 + (this.rand() - 0.5) * 80,
            radius: 3,
            maxLife: 0.26,
            color: snapshot.tick % 4 === 0 ? "#ffffff" : "#38bdf8",
            alpha: 0.95,
            drag: 0.88,
          });
        }

        // Jet Flagella plumes
        if (
          org.node.organId === "JET_FLAGELLA" &&
          (Math.abs(c.lastThrottle) > 0.1 || c.lastBoost) &&
          snapshot.tick % 2 === 0
        ) {
          const nx = Math.cos(org.worldAngle);
          const ny = Math.sin(org.worldAngle);
          const spread = (this.rand() - 0.5) * 0.45;
          const speed = 110 + this.rand() * 100;
          const cos = Math.cos(spread);
          const sin = Math.sin(spread);
          this.spawn({
            kind: "BUBBLE",
            x: org.worldX + nx * 10,
            y: org.worldY + ny * 10,
            vx: c.vx * 0.2 + (nx * cos - ny * sin) * speed,
            vy: c.vy * 0.2 + (nx * sin + ny * cos) * speed,
            radius: 2.8 + this.rand() * 2.8,
            maxLife: 0.36 + this.rand() * 0.18,
            color: c.isPlayer ? "#7dd3fc" : c.color,
            alpha: 0.78,
            drag: 0.9,
          });
        }
      }
      if (isNewTick && !c.isClone && snapshot.tick % SIM_CONFIG.wakeSampleIntervalTicks === 0) {
        const spd = Math.hypot(c.vx, c.vy);
        if (spd >= SIM_CONFIG.wakeMinSpeed) {
          let pts = this.wakeTrails.get(c.id);
          if (!pts) {
            pts = [];
            this.wakeTrails.set(c.id, pts);
          }
          pts.push({
            x: c.x,
            y: c.y,
            ang: Math.atan2(c.vy, c.vx),
            tick: snapshot.tick,
          });
          if (pts.length > MAX_WAKE_POINTS) pts.shift();
        }
      }
    }

    // Decay stale whip trails & expired wake ribbons smoothly
    if (isNewTick) {
      for (const [key, trail] of this.whipTrails.entries()) {
        if (snapshot.tick - trail.lastSeenTick > 1) {
          trail.points.shift();
          if (trail.points.length < 2) {
            this.whipTrails.delete(key);
          }
        }
      }
      const wakeCutoff = snapshot.tick - SIM_CONFIG.wakeLifetimeTicks;
      for (const [cid, pts] of this.wakeTrails.entries()) {
        while (pts.length > 0 && pts[0].tick < wakeCutoff) {
          pts.shift();
        }
        if (pts.length === 0) {
          this.wakeTrails.delete(cid);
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
    if (cue.label) {
      // Routine firing/status cues are shown cleanly in the persistent HUD event feed;
      // keep on-canvas popups crisp, attributed, and focused on impacts & high-drama moments.
      const hudOnlyLabels =
        cue.label === "BOMB LOB!" ||
        cue.label === "SIEGE!" ||
        cue.label === "BRACED!" ||
        cue.label === "INK CLOUD!" ||
        cue.label === "WHIRLPOOL!" ||
        cue.label === "MEAT HOOK!" ||
        cue.label === "ANCHORED!" ||
        cue.label === "RIM ANCHOR!";

      if (!hudOnlyLabels) {
        const dmgMatch = /^-(\d+)!?$/.exec(cue.label);
        const dmgVal = dmgMatch ? Number(dmgMatch[1]) : 0;

        // Pick which creature this world stamp belongs to:
        // Damage, severs, cracks, blocks, disrupts & KOs belong to the VICTIM; buffs/slingshots belong to the ACTOR
        const anchorId =
          cue.targetCreatureId !== undefined
            ? cue.targetCreatureId
            : cue.sourceCreatureId;
        const subjectMeta =
          anchorId !== undefined ? this.trackedCreatures.get(anchorId) : undefined;

        let displayText = cue.label;
        if (cue.kind === "LIMB_SEVER" && subjectMeta) {
          displayText = `${subjectMeta.isLocal ? "YOUR " : "FOE "}${cue.label}`;
        }

        const isBig =
          cue.label.includes("MEGA") ||
          cue.label.includes("BOOM") ||
          cue.label.includes("SUPER") ||
          cue.label.includes("APEX") ||
          cue.label.includes("SEVERED") ||
          cue.label.includes("WHIP") ||
          cue.label.includes("PENDULUM") ||
          cue.label.includes("DEPTH") ||
          cue.label.includes("FARADAY") ||
          cue.label.includes("SLINGSHOT") ||
          cue.label.includes("CRACK") ||
          cue.label.includes("GRAFTED") ||
          cue.label.includes("PHASE") ||
          cue.label.includes("KO");

        this.spawnCallout(
          cue.x,
          cue.y - 12,
          displayText,
          cue.color ?? "#f8fafc",
          isBig ? 1.14 : 0.98,
          {
            anchorCreatureId: anchorId,
            borderColor: subjectMeta?.color,
            damageNumber: dmgVal,
            maxLife: dmgVal > 0 ? 1.15 : isBig ? 1.55 : 1.32,
          }
        );
      }
    }

    switch (cue.kind) {
      case "COLLISION_THUD": {
        const count = Math.min(8, Math.max(3, Math.round(cue.intensity * 6)));
        for (let i = 0; i < count; i++) {
          const a = this.rand() * Math.PI * 2;
          const spd = 55 + this.rand() * 130 * cue.intensity;
          this.spawn({
            kind: "DOT",
            x: cue.x,
            y: cue.y,
            vx: Math.cos(a) * spd,
            vy: Math.sin(a) * spd,
            radius: 2.2 + this.rand() * 2.5,
            maxLife: 0.28 + this.rand() * 0.18,
            color: "#e2e8f0",
            alpha: 0.72,
            drag: 0.9,
          });
        }
        break;
      }
      case "LIMB_SEVER": {
        this.spawn({
          kind: "RING",
          x: cue.x,
          y: cue.y,
          vx: 0,
          vy: 0,
          radius: 10,
          maxRadius: 68,
          maxLife: 0.42,
          color: "#fb7185",
          alpha: 0.98,
          drag: 1,
          lineWidth: 6.5,
        });
        for (let i = 0; i < 20; i++) {
          const a = this.rand() * Math.PI * 2;
          const spd = 95 + this.rand() * 230;
          this.spawn({
            kind: i % 2 === 0 ? "SPARK" : "DOT",
            x: cue.x,
            y: cue.y,
            vx: Math.cos(a) * spd,
            vy: Math.sin(a) * spd,
            radius: 2.8 + this.rand() * 3.2,
            maxLife: 0.36 + this.rand() * 0.24,
            color: i % 3 === 0 ? "#fde047" : "#fb7185",
            alpha: 0.96,
            drag: 0.89,
          });
        }
        break;
      }
      case "LIMB_REGROW":
      case "SCRAP_EAT": {
        const isRegrow = cue.kind === "LIMB_REGROW";
        this.spawn({
          kind: "RING",
          x: cue.x,
          y: cue.y,
          vx: 0,
          vy: 0,
          radius: 8,
          maxRadius: isRegrow ? 54 : 36,
          maxLife: 0.38,
          color: "#34d399",
          alpha: 0.92,
          drag: 1,
          lineWidth: isRegrow ? 5.5 : 4,
        });
        const count = isRegrow ? 14 : 9;
        for (let i = 0; i < count; i++) {
          const a = this.rand() * Math.PI * 2;
          const spd = 65 + this.rand() * 145;
          this.spawn({
            kind: "BUBBLE",
            x: cue.x,
            y: cue.y,
            vx: Math.cos(a) * spd,
            vy: Math.sin(a) * spd,
            radius: 2.6 + this.rand() * 2.6,
            maxLife: 0.38 + this.rand() * 0.2,
            color: i % 2 === 0 ? "#6ee7b7" : "#fef08a",
            alpha: 0.92,
            drag: 0.91,
          });
        }
        break;
      }
      case "LIMB_GRAFT": {
        this.spawn({
          kind: "RING",
          x: cue.x,
          y: cue.y,
          vx: 0,
          vy: 0,
          radius: 10,
          maxRadius: 64,
          maxLife: 0.44,
          color: "#34d399",
          alpha: 0.96,
          drag: 1,
          lineWidth: 6,
        });
        this.spawn({
          kind: "RING",
          x: cue.x,
          y: cue.y,
          vx: 0,
          vy: 0,
          radius: 6,
          maxRadius: 42,
          maxLife: 0.32,
          color: "#fef08a",
          alpha: 0.9,
          drag: 1,
          lineWidth: 3.5,
        });
        for (let i = 0; i < 18; i++) {
          const a = (i / 18) * Math.PI * 2 + this.rand() * 0.25;
          const spd = 85 + this.rand() * 175;
          this.spawn({
            kind: i % 2 === 0 ? "SPARK" : "BUBBLE",
            x: cue.x,
            y: cue.y,
            vx: Math.cos(a) * spd,
            vy: Math.sin(a) * spd,
            radius: 2.8 + this.rand() * 2.8,
            maxLife: 0.42 + this.rand() * 0.22,
            color: i % 3 === 0 ? "#fef08a" : "#34d399",
            alpha: 0.96,
            drag: 0.9,
          });
        }
        break;
      }
      case "BOSS_PHASE": {
        const col = cue.color ?? "#f43f5e";
        const rad = cue.radius ?? 300;
        this.spawn({
          kind: "RING",
          x: cue.x,
          y: cue.y,
          vx: 0,
          vy: 0,
          radius: 24,
          maxRadius: rad,
          maxLife: 0.65,
          color: col,
          alpha: 1.0,
          drag: 1,
          lineWidth: 10,
        });
        this.spawn({
          kind: "RING",
          x: cue.x,
          y: cue.y,
          vx: 0,
          vy: 0,
          radius: 16,
          maxRadius: rad * 0.68,
          maxLife: 0.48,
          color: "#fef08a",
          alpha: 0.95,
          drag: 1,
          lineWidth: 6,
        });
        for (let i = 0; i < 34; i++) {
          const a = (i / 34) * Math.PI * 2 + this.rand() * 0.12;
          const spd = 160 + this.rand() * 340;
          this.spawn({
            kind: i % 2 === 0 ? "SPARK" : "DOT",
            x: cue.x,
            y: cue.y,
            vx: Math.cos(a) * spd,
            vy: Math.sin(a) * spd,
            radius: 3.5 + this.rand() * 4.2,
            maxLife: 0.52 + this.rand() * 0.3,
            color: i % 3 === 0 ? "#fef08a" : col,
            alpha: 0.98,
            drag: 0.91,
          });
        }
        break;
      }
      case "BLOOM_SPAWN": {
        const col = cue.color ?? "#34d399";
        this.spawn({
          kind: "RING",
          x: cue.x,
          y: cue.y,
          vx: 0,
          vy: 0,
          radius: 14,
          maxRadius: (cue.radius ?? 60) * 1.6,
          maxLife: 0.6,
          color: col,
          alpha: 0.9,
          drag: 1,
          lineWidth: 6,
        });
        for (let i = 0; i < 16; i++) {
          const a = (i / 16) * Math.PI * 2;
          const spd = 80 + this.rand() * 120;
          this.spawn({
            kind: "BUBBLE",
            x: cue.x,
            y: cue.y,
            vx: Math.cos(a) * spd,
            vy: Math.sin(a) * spd,
            radius: 3 + this.rand() * 2.5,
            maxLife: 0.5,
            color: col,
            alpha: 0.85,
            drag: 0.92,
          });
        }
        break;
      }
      case "BLOOM_CONSUME": {
        const col = cue.color ?? "#34d399";
        const rad = cue.radius ?? 70;
        this.spawn({
          kind: "RING",
          x: cue.x,
          y: cue.y,
          vx: 0,
          vy: 0,
          radius: 16,
          maxRadius: rad * 1.4,
          maxLife: 0.5,
          color: col,
          alpha: 1,
          drag: 1,
          lineWidth: 8,
        });
        this.spawn({
          kind: "RING",
          x: cue.x,
          y: cue.y,
          vx: 0,
          vy: 0,
          radius: 10,
          maxRadius: rad * 0.9,
          maxLife: 0.38,
          color: "#ffffff",
          alpha: 0.9,
          drag: 1,
          lineWidth: 4.5,
        });
        for (let i = 0; i < 24; i++) {
          const a = this.rand() * Math.PI * 2;
          const spd = 120 + this.rand() * 240;
          this.spawn({
            kind: i % 2 === 0 ? "SPARK" : "BUBBLE",
            x: cue.x,
            y: cue.y,
            vx: Math.cos(a) * spd,
            vy: Math.sin(a) * spd,
            radius: 3 + this.rand() * 3.5,
            maxLife: 0.45 + this.rand() * 0.25,
            color: i % 3 === 0 ? "#ffffff" : col,
            alpha: 0.96,
            drag: 0.9,
          });
        }
        break;
      }
      case "SPIKE_HIT":
      case "SUPERHEATED_HIT": {
        const isHot = cue.kind === "SUPERHEATED_HIT";
        if (isHot) {
          this.spawn({
            kind: "RING",
            x: cue.x,
            y: cue.y,
            vx: 0,
            vy: 0,
            radius: 10,
            maxRadius: 72,
            maxLife: 0.38,
            color: "#38bdf8",
            alpha: 0.95,
            drag: 1,
            lineWidth: 6.5,
          });
        }
        const count = isHot ? 18 : 12;
        for (let i = 0; i < count; i++) {
          const a = this.rand() * Math.PI * 2;
          const spd = 130 + this.rand() * 250 * Math.max(0.7, cue.intensity);
          this.spawn({
            kind: "SPARK",
            x: cue.x,
            y: cue.y,
            vx: Math.cos(a) * spd,
            vy: Math.sin(a) * spd,
            radius: isHot ? 3.2 : 2.6,
            maxLife: 0.3 + this.rand() * 0.18,
            color: isHot
              ? i % 2 === 0
                ? "#38bdf8"
                : "#ffffff"
              : i % 2 === 0
              ? "#fef08a"
              : "#ffffff",
            alpha: 0.98,
            drag: 0.88,
          });
        }
        break;
      }
      case "BUMPER_BOING":
      case "REEF_BOUNCE": {
        const col = cue.kind === "REEF_BOUNCE" ? "#94a3b8" : "#fbbf24";
        this.spawn({
          kind: "RING",
          x: cue.x,
          y: cue.y,
          vx: 0,
          vy: 0,
          radius: 10,
          maxRadius: 48 + cue.intensity * 26,
          maxLife: 0.34,
          color: col,
          alpha: 0.85,
          drag: 1,
          lineWidth: 4.5,
        });
        for (let i = 0; i < 6; i++) {
          const a = this.rand() * Math.PI * 2;
          const spd = 90 + this.rand() * 130;
          this.spawn({
            kind: cue.kind === "REEF_BOUNCE" ? "BUBBLE" : "SPARK",
            x: cue.x,
            y: cue.y,
            vx: Math.cos(a) * spd,
            vy: Math.sin(a) * spd,
            radius: 2.4,
            maxLife: 0.3,
            color: col,
            alpha: 0.85,
            drag: 0.9,
          });
        }
        break;
      }
      case "BUMPER_BLAST":
      case "SLINGSHOT_BLAST": {
        const isWhip = cue.kind === "SLINGSHOT_BLAST";
        const r = cue.radius ?? 175;
        this.spawn({
          kind: "RING",
          x: cue.x,
          y: cue.y,
          vx: 0,
          vy: 0,
          radius: 18,
          maxRadius: r,
          maxLife: 0.44,
          color: isWhip ? "#fde047" : "#f59e0b",
          alpha: 0.98,
          drag: 1,
          lineWidth: 8,
        });
        this.spawn({
          kind: "RING",
          x: cue.x,
          y: cue.y,
          vx: 0,
          vy: 0,
          radius: 10,
          maxRadius: r * 0.65,
          maxLife: 0.34,
          color: "#ffffff",
          alpha: 0.8,
          drag: 1,
          lineWidth: 4,
        });
        for (let i = 0; i < 16; i++) {
          const a = (i / 16) * Math.PI * 2 + this.rand() * 0.2;
          const spd = 190 + this.rand() * 170;
          this.spawn({
            kind: "BUBBLE",
            x: cue.x,
            y: cue.y,
            vx: Math.cos(a) * spd,
            vy: Math.sin(a) * spd,
            radius: 3.2 + this.rand() * 2.8,
            maxLife: 0.42,
            color: "#fde68a",
            alpha: 0.9,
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
          radius: 8,
          maxRadius: 42,
          maxLife: 0.3,
          color: cue.color ?? "#38bdf8",
          alpha: 0.85,
          drag: 1,
          lineWidth: 4.5,
        });
        for (let i = 0; i < 8; i++) {
          const a = this.rand() * Math.PI * 2;
          const spd = 90 + this.rand() * 160;
          this.spawn({
            kind: "BUBBLE",
            x: cue.x,
            y: cue.y,
            vx: Math.cos(a) * spd,
            vy: Math.sin(a) * spd,
            radius: 2.8 + this.rand() * 3,
            maxLife: 0.35,
            color: cue.color ?? "#7dd3fc",
            alpha: 0.88,
            drag: 0.9,
          });
        }
        break;
      }
      case "WEAPON_CHARGE": {
        this.spawn({
          kind: "RING",
          x: cue.x,
          y: cue.y,
          vx: 0,
          vy: 0,
          radius: 18,
          maxRadius: 4,
          maxLife: 0.17,
          color: cue.color ?? "#f97316",
          alpha: 0.85,
          drag: 1,
          lineWidth: 2.6,
        });
        break;
      }
      case "SPITTER_FIRE":
      case "ACID_HIT":
      case "SIEGE_HIT": {
        const count = cue.kind === "SPITTER_FIRE" ? 7 : 14;
        if (cue.kind === "SIEGE_HIT") {
          this.spawn({
            kind: "RING",
            x: cue.x,
            y: cue.y,
            vx: 0,
            vy: 0,
            radius: 10,
            maxRadius: 56,
            maxLife: 0.36,
            color: "#a3e635",
            alpha: 0.95,
            drag: 1,
            lineWidth: 5.5,
          });
        }
        for (let i = 0; i < count; i++) {
          const a = this.rand() * Math.PI * 2;
          const spd = 80 + this.rand() * 180;
          this.spawn({
            kind: "BUBBLE",
            x: cue.x,
            y: cue.y,
            vx: Math.cos(a) * spd,
            vy: Math.sin(a) * spd,
            radius: 2.8 + this.rand() * 3.5,
            maxLife: 0.38 + this.rand() * 0.2,
            color: cue.color ?? (i % 3 === 0 ? "#ecfccb" : "#a3e635"),
            alpha: 0.92,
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
          radius: 10,
          maxRadius: 52,
          maxLife: 0.36,
          color: "#2dd4bf",
          alpha: 0.95,
          drag: 1,
          lineWidth: 5.5,
        });
        break;
      }
      case "GRINDER_SHRED": {
        for (let i = 0; i < 8; i++) {
          const a = this.rand() * Math.PI * 2;
          const spd = 110 + this.rand() * 180;
          this.spawn({
            kind: "SPARK",
            x: cue.x,
            y: cue.y,
            vx: Math.cos(a) * spd,
            vy: Math.sin(a) * spd,
            radius: 2.4,
            maxLife: 0.28 + this.rand() * 0.14,
            color: cue.color ?? "#fb7185",
            alpha: 0.95,
            drag: 0.88,
          });
        }
        break;
      }
      case "BLISTER_EXPLODE":
      case "REACTIVE_BLAST":
      case "MINE_EXPLODE":
      case "BOMB_EXPLODE": {
        const r = cue.radius ?? 185;
        const primaryColor =
          cue.kind === "MINE_EXPLODE" || cue.kind === "BOMB_EXPLODE"
            ? "#f97316"
            : "#ef4444";
        this.spawn({
          kind: "RING",
          x: cue.x,
          y: cue.y,
          vx: 0,
          vy: 0,
          radius: 16,
          maxRadius: r,
          maxLife: 0.48,
          color: primaryColor,
          alpha: 1.0,
          drag: 1,
          lineWidth: 9,
        });
        this.spawn({
          kind: "RING",
          x: cue.x,
          y: cue.y,
          vx: 0,
          vy: 0,
          radius: 10,
          maxRadius: r * 0.72,
          maxLife: 0.36,
          color: "#fef08a",
          alpha: 0.95,
          drag: 1,
          lineWidth: 5.5,
        });
        for (let i = 0; i < 26; i++) {
          const a = this.rand() * Math.PI * 2;
          const spd = 140 + this.rand() * 340;
          this.spawn({
            kind: i % 2 === 0 ? "SPARK" : "DOT",
            x: cue.x,
            y: cue.y,
            vx: Math.cos(a) * spd,
            vy: Math.sin(a) * spd,
            radius: 3.5 + this.rand() * 4.5,
            maxLife: 0.4 + this.rand() * 0.25,
            color: i % 3 === 0 ? "#fef08a" : primaryColor,
            alpha: 0.98,
            drag: 0.9,
          });
        }
        break;
      }
      case "GRAVITY_PULL": {
        this.spawn({
          kind: "INWARD_RING",
          x: cue.x,
          y: cue.y,
          vx: 0,
          vy: 0,
          radius: 26,
          maxRadius: cue.radius ?? 220,
          maxLife: 0.36,
          color: "#c084fc",
          alpha: 0.62,
          drag: 1,
          lineWidth: 3.5,
        });
        break;
      }
      case "CHAIN_TRIGGER":
      case "MITOSIS_SPAWN":
      case "VAMPIRISM_HEAL": {
        this.spawn({
          kind: "RING",
          x: cue.x,
          y: cue.y,
          vx: 0,
          vy: 0,
          radius: 12,
          maxRadius: cue.radius ?? 60,
          maxLife: 0.4,
          color: cue.color ?? "#f97316",
          alpha: 0.9,
          drag: 1,
          lineWidth: 5,
        });
        break;
      }
      case "CHITIN_BLOCK": {
        // Metallic white-slate deflect ring + sharp diamond ricochet glint + angled sparks
        this.spawn({
          kind: "RING",
          x: cue.x,
          y: cue.y,
          vx: 0,
          vy: 0,
          radius: 7,
          maxRadius: 36,
          maxLife: 0.22,
          color: "#e2e8f0",
          alpha: 0.88,
          drag: 1,
          lineWidth: 3.2,
        });
        this.spawn({
          kind: "GLINT",
          x: cue.x,
          y: cue.y,
          vx: 0,
          vy: 0,
          radius: 14,
          maxRadius: 18,
          maxLife: 0.18,
          color: "#ffffff",
          alpha: 0.96,
          drag: 1,
          lineWidth: 2.2,
        });
        for (let i = 0; i < 13; i++) {
          const a = this.rand() * Math.PI * 2;
          const spd = 135 + this.rand() * 220;
          this.spawn({
            kind: "SPARK",
            x: cue.x,
            y: cue.y,
            vx: Math.cos(a) * spd,
            vy: Math.sin(a) * spd,
            radius: 2.3,
            maxLife: 0.24 + this.rand() * 0.1,
            color: i % 3 === 0 ? "#ffffff" : i % 3 === 1 ? "#cbd5e1" : "#94a3b8",
            alpha: 0.96,
            drag: 0.85,
          });
        }
        break;
      }
      case "ARMOR_CRACK": {
        // Bold amber-gold fracture shock ring + bright core glint + flying chitin shards
        this.spawn({
          kind: "RING",
          x: cue.x,
          y: cue.y,
          vx: 0,
          vy: 0,
          radius: 8,
          maxRadius: 48,
          maxLife: 0.28,
          color: "#f59e0b",
          alpha: 0.95,
          drag: 1,
          lineWidth: 4.2,
        });
        this.spawn({
          kind: "GLINT",
          x: cue.x,
          y: cue.y,
          vx: 0,
          vy: 0,
          radius: 18,
          maxRadius: 24,
          maxLife: 0.22,
          color: "#fef08a",
          alpha: 0.98,
          drag: 1,
          lineWidth: 2.8,
        });
        for (let i = 0; i < 18; i++) {
          const a = this.rand() * Math.PI * 2;
          const spd = 160 + this.rand() * 270;
          this.spawn({
            kind: "SPARK",
            x: cue.x,
            y: cue.y,
            vx: Math.cos(a) * spd,
            vy: Math.sin(a) * spd,
            radius: 2.8,
            maxLife: 0.28 + this.rand() * 0.14,
            color: i % 3 === 0 ? "#fef08a" : i % 3 === 1 ? "#f59e0b" : "#cbd5e1",
            alpha: 0.98,
            drag: 0.86,
          });
        }
        break;
      }
      case "MELEE_CRIT": {
        // High-energy golden sweet-spot whip-crit burst
        this.spawn({
          kind: "RING",
          x: cue.x,
          y: cue.y,
          vx: 0,
          vy: 0,
          radius: 8,
          maxRadius: 44,
          maxLife: 0.24,
          color: "#fde047",
          alpha: 0.92,
          drag: 1,
          lineWidth: 3.6,
        });
        this.spawn({
          kind: "GLINT",
          x: cue.x,
          y: cue.y,
          vx: 0,
          vy: 0,
          radius: 17,
          maxRadius: 22,
          maxLife: 0.2,
          color: "#ffffff",
          alpha: 0.98,
          drag: 1,
          lineWidth: 2.5,
        });
        for (let i = 0; i < 16; i++) {
          const a = this.rand() * Math.PI * 2;
          const spd = 170 + this.rand() * 250;
          this.spawn({
            kind: "SPARK",
            x: cue.x,
            y: cue.y,
            vx: Math.cos(a) * spd,
            vy: Math.sin(a) * spd,
            radius: 2.5,
            maxLife: 0.24 + this.rand() * 0.12,
            color: i % 2 === 0 ? "#fde047" : "#ffffff",
            alpha: 0.96,
            drag: 0.85,
          });
        }
        break;
      }
      case "FLESH_HIT": {
        // Glossy bioluminescent ichor & amber droplets for fleshy limb/Core hits
        const count = Math.min(13, Math.max(7, Math.round(6 + cue.intensity * 6)));
        this.spawn({
          kind: "RING",
          x: cue.x,
          y: cue.y,
          vx: 0,
          vy: 0,
          radius: 5,
          maxRadius: 28 + cue.intensity * 10,
          maxLife: 0.24,
          color: "#fbbf24",
          alpha: 0.72,
          drag: 1,
          lineWidth: 2.8,
        });
        for (let i = 0; i < count; i++) {
          const a = this.rand() * Math.PI * 2;
          const spd = 75 + this.rand() * 170 * Math.max(0.7, cue.intensity);
          this.spawn({
            kind: i % 3 === 0 ? "BUBBLE" : "ICHOR",
            x: cue.x,
            y: cue.y,
            vx: Math.cos(a) * spd,
            vy: Math.sin(a) * spd,
            radius: 2.6 + this.rand() * 2.9,
            maxLife: 0.32 + this.rand() * 0.2,
            color: i % 3 === 0 ? "#fbbf24" : i % 3 === 1 ? "#fb7185" : cue.color ?? "#fde047",
            alpha: 0.94,
            drag: 0.9,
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
          radius: 20,
          maxRadius: 175,
          maxLife: 0.52,
          color: cue.color ?? "#22d3ee",
          alpha: 1.0,
          drag: 1,
          lineWidth: 9,
        });
        for (let i = 0; i < 30; i++) {
          const a = this.rand() * Math.PI * 2;
          const spd = 100 + this.rand() * 290;
          this.spawn({
            kind: i % 2 === 0 ? "BUBBLE" : "DOT",
            x: cue.x,
            y: cue.y,
            vx: Math.cos(a) * spd,
            vy: Math.sin(a) * spd,
            radius: 3.5 + this.rand() * 5,
            maxLife: 0.5 + this.rand() * 0.35,
            color: i % 3 === 0 ? "#ffffff" : cue.color ?? "#22d3ee",
            alpha: 0.95,
            drag: 0.92,
          });
        }
        break;
      }
      case "SHELL_DEFLECT": {
        this.spawn({
          kind: "RING",
          x: cue.x,
          y: cue.y,
          vx: 0,
          vy: 0,
          radius: 8,
          maxRadius: 40,
          maxLife: 0.24,
          color: "#fbbf24",
          alpha: 0.9,
          drag: 1,
          lineWidth: 3.6,
        });
        this.spawn({
          kind: "GLINT",
          x: cue.x,
          y: cue.y,
          vx: 0,
          vy: 0,
          radius: 15,
          maxRadius: 20,
          maxLife: 0.2,
          color: "#fef3c7",
          alpha: 0.96,
          drag: 1,
          lineWidth: 2.2,
        });
        for (let i = 0; i < 12; i++) {
          const a = this.rand() * Math.PI * 2;
          const spd = 130 + this.rand() * 210;
          this.spawn({
            kind: "SPARK",
            x: cue.x,
            y: cue.y,
            vx: Math.cos(a) * spd,
            vy: Math.sin(a) * spd,
            radius: 2.2,
            maxLife: 0.24 + this.rand() * 0.12,
            color: i % 2 === 0 ? "#fde68a" : "#fbbf24",
            alpha: 0.95,
            drag: 0.86,
          });
        }
        break;
      }
      case "ANCHOR_FIRE":
      case "ANCHOR_LATCH": {
        const isLatch = cue.kind === "ANCHOR_LATCH";
        this.spawn({
          kind: "RING",
          x: cue.x,
          y: cue.y,
          vx: 0,
          vy: 0,
          radius: 8,
          maxRadius: isLatch ? 48 : 30,
          maxLife: isLatch ? 0.34 : 0.22,
          color: "#14b8a6",
          alpha: 0.92,
          drag: 1,
          lineWidth: isLatch ? 4.8 : 3.2,
        });
        for (let i = 0; i < (isLatch ? 12 : 6); i++) {
          const a = this.rand() * Math.PI * 2;
          const spd = 90 + this.rand() * 170;
          this.spawn({
            kind: isLatch ? "SPARK" : "BUBBLE",
            x: cue.x,
            y: cue.y,
            vx: Math.cos(a) * spd,
            vy: Math.sin(a) * spd,
            radius: 2.4,
            maxLife: 0.28 + this.rand() * 0.14,
            color: i % 2 === 0 ? "#99f6e4" : "#14b8a6",
            alpha: 0.92,
            drag: 0.89,
          });
        }
        break;
      }
      case "VOLTAIC_ZAP": {
        const col = cue.color ?? "#818cf8";
        this.spawn({
          kind: "RING",
          x: cue.x,
          y: cue.y,
          vx: 0,
          vy: 0,
          radius: 8,
          maxRadius: 46,
          maxLife: 0.26,
          color: col,
          alpha: 0.92,
          drag: 1,
          lineWidth: 4.2,
        });
        for (let i = 0; i < 14; i++) {
          const a = this.rand() * Math.PI * 2;
          const spd = 140 + this.rand() * 240;
          this.spawn({
            kind: "SPARK",
            x: cue.x,
            y: cue.y,
            vx: Math.cos(a) * spd,
            vy: Math.sin(a) * spd,
            radius: 2.4,
            maxLife: 0.24 + this.rand() * 0.14,
            color: i % 3 === 0 ? "#ffffff" : col,
            alpha: 0.96,
            drag: 0.85,
          });
        }
        break;
      }
      case "INK_VENT":
      case "INK_IGNITE": {
        const isIgnite = cue.kind === "INK_IGNITE";
        this.spawn({
          kind: "RING",
          x: cue.x,
          y: cue.y,
          vx: 0,
          vy: 0,
          radius: 16,
          maxRadius: cue.radius ?? 120,
          maxLife: 0.44,
          color: isIgnite ? "#e879f9" : "#a855f7",
          alpha: isIgnite ? 0.95 : 0.72,
          drag: 1,
          lineWidth: isIgnite ? 6.5 : 5,
        });
        for (let i = 0; i < 16; i++) {
          const a = this.rand() * Math.PI * 2;
          const spd = 70 + this.rand() * 165;
          this.spawn({
            kind: isIgnite ? "SPARK" : "BUBBLE",
            x: cue.x,
            y: cue.y,
            vx: Math.cos(a) * spd,
            vy: Math.sin(a) * spd,
            radius: 3.2 + this.rand() * 3.8,
            maxLife: 0.42 + this.rand() * 0.2,
            color: isIgnite
              ? i % 2 === 0
                ? "#fde047"
                : "#e879f9"
              : i % 2 === 0
                ? "#c084fc"
                : "#6b21a8",
            alpha: 0.86,
            drag: 0.91,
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

    for (let i = 0; i < MAX_CALLOUTS; i++) {
      const c = this.callouts[i];
      if (!c.active) continue;
      c.life -= dt;
      if (c.life <= 0) {
        c.active = false;
        continue;
      }
      const dy = c.vy * dt;
      c.vy *= Math.pow(0.91, dt * 60);
      if (c.anchorCreatureId !== null) {
        const tracked = this.trackedCreatures.get(c.anchorCreatureId);
        c.offsetY += dy;
        if (tracked) {
          c.x = tracked.x + c.offsetX;
          c.y = tracked.y + c.offsetY;
        } else {
          c.y += dy;
        }
      } else {
        c.y += dy;
      }
    }
  }

  /**
   * Renders hydrodynamic slipstream wake ribbons and kinetic whip-arc motion smears (drawn before creatures).
   */
  renderWhipTrails(ctx: CanvasRenderingContext2D): void {
    // 1. Hydrodynamic Wake Slipstream Corridors (visible draftable cyan wake ribbons + chevrons)
    if (this.wakeTrails.size > 0) {
      ctx.save();
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      for (const pts of this.wakeTrails.values()) {
        if (pts.length < 2) continue;
        for (let i = 1; i < pts.length; i++) {
          const prev = pts[i - 1];
          const cur = pts[i];
          const segDist = Math.hypot(cur.x - prev.x, cur.y - prev.y);
          if (segDist > 160) continue; // Skip discontinuities
          const age = Math.max(0, this.lastSnapshotTick - cur.tick);
          const lifeFrac = Math.max(0, 1 - age / Math.max(1, SIM_CONFIG.wakeLifetimeTicks));
          const posFrac = i / pts.length;
          const alpha = lifeFrac * (0.14 + posFrac * 0.24);
          const width = 16 + posFrac * 24;

          // Soft cyan slipstream water corridor
          ctx.strokeStyle = "#38bdf8";
          ctx.globalAlpha = alpha * 0.55;
          ctx.lineWidth = width;
          ctx.beginPath();
          ctx.moveTo(prev.x, prev.y);
          ctx.lineTo(cur.x, cur.y);
          ctx.stroke();

          // Twin bright hydrodynamic wake edges
          const nx = -Math.sin(cur.ang);
          const ny = Math.cos(cur.ang);
          const pnx = -Math.sin(prev.ang);
          const pny = Math.cos(prev.ang);
          const halfW = width * 0.48;
          ctx.strokeStyle = "#bae6fd";
          ctx.globalAlpha = alpha * 0.95;
          ctx.lineWidth = 1.6;
          for (const side of [-1, 1]) {
            ctx.beginPath();
            ctx.moveTo(prev.x + pnx * halfW * side, prev.y + pny * halfW * side);
            ctx.lineTo(cur.x + nx * halfW * side, cur.y + ny * halfW * side);
            ctx.stroke();
          }

          // Directional draft chevrons every 3 samples
          if (i % 3 === 0 && lifeFrac > 0.18) {
            ctx.save();
            ctx.translate(cur.x, cur.y);
            ctx.rotate(cur.ang);
            ctx.strokeStyle = "#e0f2fe";
            ctx.globalAlpha = lifeFrac * 0.58;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(-6, -8);
            ctx.lineTo(4, 0);
            ctx.lineTo(-6, 8);
            ctx.stroke();
            ctx.restore();
          }
        }
      }
      ctx.restore();
    }

    if (this.whipTrails.size === 0) return;
    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (const trail of this.whipTrails.values()) {
      const pts = trail.points;
      if (pts.length < 2) continue;
      for (let i = 1; i < pts.length; i++) {
        const frac = i / pts.length;
        const speedNorm = Math.min(
          1,
          (pts[i].speed - SIM_CONFIG.whipTrailSpeedThreshold) / 360
        );
        // Outer luminous smear
        ctx.strokeStyle = trail.color;
        ctx.globalAlpha = frac * (0.28 + speedNorm * 0.35);
        ctx.lineWidth = (5 + speedNorm * 9) * frac;
        ctx.beginPath();
        ctx.moveTo(pts[i - 1].x, pts[i - 1].y);
        ctx.lineTo(pts[i].x, pts[i].y);
        ctx.stroke();

        // Crisp hot white core
        ctx.strokeStyle = "#ffffff";
        ctx.globalAlpha = frac * (0.22 + speedNorm * 0.42);
        ctx.lineWidth = (1.6 + speedNorm * 2.8) * frac;
        ctx.beginPath();
        ctx.moveTo(pts[i - 1].x, pts[i - 1].y);
        ctx.lineTo(pts[i].x, pts[i].y);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  render(ctx: CanvasRenderingContext2D, showCallouts = true): void {
    ctx.save();
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.pool[i];
      if (!p.active) continue;
      const t = 1 - p.life / p.maxLife;
      const fade = (1 - t) * p.alpha;

      ctx.globalAlpha = Math.max(0, Math.min(1, fade));

      if (p.kind === "RING") {
        const ease = 1 - (1 - t) * (1 - t);
        const r = p.radius + (p.maxRadius - p.radius) * ease;
        ctx.strokeStyle = p.color;
        ctx.lineWidth = Math.max(1.8, (1 - t) * p.lineWidth);
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        ctx.stroke();
      } else if (p.kind === "INWARD_RING") {
        const r = p.maxRadius - (p.maxRadius - p.radius) * t;
        ctx.strokeStyle = p.color;
        ctx.lineWidth = Math.max(1.5, p.lineWidth * (0.4 + t * 0.6));
        ctx.setLineDash([12, 10]);
        ctx.beginPath();
        ctx.arc(p.x, p.y, Math.max(8, r), 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      } else if (p.kind === "SPARK") {
        ctx.strokeStyle = p.color;
        ctx.lineWidth = p.radius;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - p.vx * 0.036, p.y - p.vy * 0.036);
        ctx.stroke();
      } else if (p.kind === "GLINT") {
        // Crisp 4-point metallic ricochet starflash (Chitin deflects & heavy crits)
        const arm = p.radius * (1 - t * 0.45);
        const cross = arm * 0.28;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y - arm);
        ctx.lineTo(p.x + cross, p.y - cross);
        ctx.lineTo(p.x + arm, p.y);
        ctx.lineTo(p.x + cross, p.y + cross);
        ctx.lineTo(p.x, p.y + arm);
        ctx.lineTo(p.x - cross, p.y + cross);
        ctx.lineTo(p.x - arm, p.y);
        ctx.lineTo(p.x - cross, p.y - cross);
        ctx.closePath();
        ctx.fill();
      } else if (p.kind === "ICHOR") {
        // Glossy organic bioluminescent droplet with tiny wet specular dot
        const r = Math.max(1, p.radius * (1 - t * 0.38));
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "rgba(255, 255, 255, 0.72)";
        ctx.beginPath();
        ctx.arc(p.x - r * 0.3, p.y - r * 0.3, Math.max(0.6, r * 0.32), 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === "BUBBLE") {
        const r = p.radius * (0.75 + t * 0.45);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "rgba(255,255,255,0.5)";
        ctx.lineWidth = 0.9;
        ctx.stroke();
      } else {
        const r = p.radius * (1 - t * 0.4);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, Math.max(0.8, r), 0, Math.PI * 2);
        ctx.fill();
      }
    }

    if (showCallouts) {
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      for (let i = 0; i < MAX_CALLOUTS; i++) {
        const c = this.callouts[i];
        if (!c.active) continue;
        const t = 1 - c.life / c.maxLife;
        let alpha: number;
        if (t < 0.08) {
          alpha = t / 0.08;
        } else if (t < 0.65) {
          alpha = 1;
        } else {
          const u = (t - 0.65) / 0.35;
          alpha = (1 - u) * (1 - u);
        }
        ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
        const fontSize = Math.round(13.5 * c.scale);
        ctx.font = `800 ${fontSize}px "Outfit", system-ui, sans-serif`;

        // Crisp compact dark scrim with subject creature's hull color border so ownership is unmistakable
        if (c.borderColor) {
          const textW = ctx.measureText(c.text).width;
          const padX = c.damageAccum > 0 ? 7 : 9;
          const boxW = textW + padX * 2;
          const boxH = fontSize + 7;
          ctx.fillStyle = "rgba(4, 11, 18, 0.8)";
          ctx.strokeStyle = c.borderColor;
          ctx.lineWidth = c.damageAccum > 0 ? 1.3 : 1.7;
          ctx.beginPath();
          ctx.roundRect(c.x - boxW / 2, c.y - boxH / 2, boxW, boxH, 5);
          ctx.fill();
          ctx.stroke();
        } else {
          ctx.lineWidth = 3.5;
          ctx.strokeStyle = "rgba(4, 10, 16, 0.92)";
          ctx.strokeText(c.text, c.x, c.y);
        }

        ctx.fillStyle = c.color;
        ctx.fillText(c.text, c.x, c.y + 0.5);
      }
    }

    ctx.restore();
  }
}
