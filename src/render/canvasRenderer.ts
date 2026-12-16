import { CONFIG } from '../config.ts';
import type { EffectId, FactionId, SimSnapshot, UnitEntity } from '../sim/types.ts';
import type { ParticleSystem } from './particles.ts';
import { drawFactionUnitBody } from './unitAssets.ts';

export interface RenderOptions {
  showDebug: boolean;
  showCallouts?: boolean;
  particles?: ParticleSystem | null;
}

const TELEGRAPH_TICKS = 24; // 0.4s warning ring before periodic rune fire

const EFFECT_TELEGRAPH_COLOR: Record<EffectId, string> = {
  SHOCKWAVE: '#fbbf24',
  MIASMA_POOL: '#a3e635',
  SIPHON_TETHER: '#c084fc',
  WARD_PULSE: '#7dd3fc',
  SPAWN_MINIONS: '#f8fafc',
  ACID_BILE: '#bef264',
  SOUL_SHACKLE: '#d8b4fe',
  ARC_TESLA: '#38bdf8',
};

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  const num = Number.parseInt(full, 16);
  if (Number.isNaN(num)) return `rgba(200, 210, 225, ${alpha})`;
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function traceHexagon(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number, rot: number): void {
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = rot + (i * Math.PI) / 3;
    const px = x + Math.cos(a) * radius;
    const py = y + Math.sin(a) * radius;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

/**
 * Stateless L2/L3 HTML5 Canvas 2D renderer.
 * Reads a SimSnapshot and never mutates simulation state.
 */
export function renderSimSnapshot(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  snapshot: Readonly<SimSnapshot>,
  options: RenderOptions,
): void {
  ctx.save();
  ctx.clearRect(0, 0, width, height);

  // Obsidian-slate stage backdrop (#0B0E14)
  ctx.fillStyle = '#0B0E14';
  ctx.fillRect(0, 0, width, height);

  const padding = 24;
  const usable = Math.max(120, Math.min(width, height) - padding * 2);
  const scale = usable / (snapshot.arenaRadius * 2);
  const cx = width * 0.5;
  const cy = height * 0.5;

  // Subtle ambient vignette behind the petri-dish stage
  const stageGlow = ctx.createRadialGradient(cx, cy, usable * 0.25, cx, cy, usable * 0.72);
  stageGlow.addColorStop(0, 'rgba(30, 41, 59, 0.22)');
  stageGlow.addColorStop(1, 'rgba(11, 14, 20, 0)');
  ctx.fillStyle = stageGlow;
  ctx.fillRect(0, 0, width, height);

  ctx.translate(cx, cy);
  ctx.scale(scale, scale);

  const colorMap = new Map<string, string>();
  const factionMap = new Map<string, FactionId>();
  for (const wb of snapshot.warbands) {
    colorMap.set(wb.id, wb.color);
    factionMap.set(wb.id, wb.faction);
  }
  const unitMap = new Map<number, UnitEntity>();
  for (const u of snapshot.units) {
    unitMap.set(u.id, u);
  }

  // 1. Dark Arcane Petri-Dish Arena Floor (L3)
  drawArenaFloor(ctx, snapshot);

  // 2. Ground Hazard Zones (MIASMA_POOL I & Tier II Creeping Blight)
  drawHazardZones(ctx, snapshot, colorMap);

  // 3. Delayed Effects Telegraph (SHOCKWAVE II Aftershock countdown ring)
  drawDelayedEffects(ctx, snapshot, colorMap);

  // 4. Under-unit expanding rings & rune VFX
  drawUnderUnitEvents(ctx, snapshot, colorMap);

  // 5. Active SIPHON_TETHER elastic beams with flowing energy beads
  drawSiphonTethers(ctx, snapshot, unitMap, colorMap);

  // 6. Debug Overlay if enabled
  if (options.showDebug) {
    drawDebugOverlay(ctx, snapshot, unitMap, colorMap);
  }

  // 7. Grounding Shadows beneath all units and projectiles
  drawGroundingShadows(ctx, snapshot);

  // 8. Units (minions first, then base chassis) with unique faction silhouettes, lunges, recoil & telegraphs
  for (const u of snapshot.units) {
    if (u.isMinion) {
      drawUnit(
        ctx,
        u,
        colorMap.get(u.warbandId) ?? '#94a3b8',
        factionMap.get(u.warbandId) ?? 'NEUTRAL',
        snapshot.tick,
      );
    }
  }
  for (const u of snapshot.units) {
    if (!u.isMinion) {
      drawUnit(
        ctx,
        u,
        colorMap.get(u.warbandId) ?? '#94a3b8',
        factionMap.get(u.warbandId) ?? 'NEUTRAL',
        snapshot.tick,
      );
    }
  }

  // 9. Projectiles (Arcane Bolts + Flesh-Weavers Acid Bile)
  drawProjectiles(ctx, snapshot, colorMap);

  // 10. Over-unit VFX (shield blocks, melee arcs, Arc Tesla chains, Soul Shackle chains)
  drawOverUnitEvents(ctx, snapshot, colorMap);

  // 11. Pooled particle bursts, trails, bubbles, and sparks
  if (options.particles) {
    options.particles.renderParticles(ctx);
  }

  // 12. Sudden Death Closing Miasma crimson-violet animated boundary
  drawSuddenDeathOverlay(ctx, snapshot);

  // 13. Optional Floating Combat Callouts
  if (options.showCallouts && options.particles) {
    options.particles.renderCallouts(ctx);
  }

  ctx.restore();
}

function drawArenaFloor(ctx: CanvasRenderingContext2D, snapshot: Readonly<SimSnapshot>): void {
  const R = snapshot.arenaRadius;

  // Outer ambient dish shadow rim
  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, R + 8, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
  ctx.fill();

  // Lit circular petri-dish surface (#121722 center -> #0D111A rim)
  const grad = ctx.createRadialGradient(0, -R * 0.12, R * 0.06, 0, 0, R);
  grad.addColorStop(0, '#182030');
  grad.addColorStop(0.55, '#121722');
  grad.addColorStop(0.92, '#0E131D');
  grad.addColorStop(1, '#0B0F17');

  ctx.beginPath();
  ctx.arc(0, 0, R, 0, Math.PI * 2);
  ctx.fillStyle = grad;
  ctx.fill();

  // Soft inner rim arcane glow
  const rimGlow = ctx.createRadialGradient(0, 0, R * 0.86, 0, 0, R);
  rimGlow.addColorStop(0, 'rgba(56, 189, 248, 0)');
  rimGlow.addColorStop(0.85, 'rgba(56, 189, 248, 0.04)');
  rimGlow.addColorStop(1, 'rgba(148, 163, 184, 0.14)');
  ctx.beginPath();
  ctx.arc(0, 0, R, 0, Math.PI * 2);
  ctx.fillStyle = rimGlow;
  ctx.fill();

  // Faint concentric range rings
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.07)';
  ctx.lineWidth = 1.4;
  for (const ringR of [150, 300, 450]) {
    ctx.beginPath();
    ctx.arc(0, 0, ringR, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Subtle dashed steering margin ring
  ctx.save();
  ctx.setLineDash([7, 11]);
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.11)';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.arc(0, 0, R - CONFIG.arena.wallSteerMargin, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // Sector dividers & faction edge beacons
  const n = snapshot.warbands.length;
  if (n >= 2) {
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.06)';
    ctx.lineWidth = 1.2;
    for (let i = 0; i < n; i++) {
      const dividerAngle = (2 * Math.PI * (i + 0.5)) / n - Math.PI / 2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(dividerAngle) * 76, Math.sin(dividerAngle) * 76);
      ctx.lineTo(Math.cos(dividerAngle) * R, Math.sin(dividerAngle) * R);
      ctx.stroke();
    }

    for (let i = 0; i < n; i++) {
      const wb = snapshot.warbands[i];
      const wedgeCenter = (2 * Math.PI * i) / n - Math.PI / 2;
      const halfArc = (Math.PI / n) * 0.38;
      ctx.beginPath();
      ctx.arc(0, 0, R - 4, wedgeCenter - halfArc, wedgeCenter + halfArc);
      ctx.strokeStyle = hexToRgba(wb.color, 0.58);
      ctx.lineWidth = 4.5;
      ctx.lineCap = 'round';
      ctx.stroke();
    }
  }

  // Arcane center sigil reticle
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.arc(0, 0, 26, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-14, 0);
  ctx.lineTo(14, 0);
  ctx.moveTo(0, -14);
  ctx.lineTo(0, 14);
  ctx.stroke();

  // Crisp metallic outer bezel
  ctx.beginPath();
  ctx.arc(0, 0, R, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.26)';
  ctx.lineWidth = 2.8;
  ctx.stroke();

  ctx.restore();
}

function drawGroundingShadows(ctx: CanvasRenderingContext2D, snapshot: Readonly<SimSnapshot>): void {
  ctx.save();
  ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
  for (const u of snapshot.units) {
    ctx.beginPath();
    ctx.ellipse(u.x + 3.5, u.y + 6, u.radius * 0.96, u.radius * 0.72, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
  for (const p of snapshot.projectiles) {
    ctx.beginPath();
    ctx.ellipse(p.x + 2.5, p.y + 5.5, p.radius * 1.05, p.radius * 0.65, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawHazardZones(
  ctx: CanvasRenderingContext2D,
  snapshot: Readonly<SimSnapshot>,
  colorMap: Map<string, string>,
): void {
  for (const h of snapshot.hazards) {
    const color = colorMap.get(h.warbandId) ?? '#84cc16';
    // Smooth fade-out during final 45 ticks as required
    const fadeOut = Math.min(1, h.ticksRemaining / 45);
    const fadeIn = Math.min(1, (h.maxTicks - h.ticksRemaining + 1) / 12);
    const alpha = fadeIn * fadeOut;

    ctx.save();
    const poolGrad = ctx.createRadialGradient(h.x, h.y, h.radius * 0.1, h.x, h.y, h.radius);
    if (h.isTier2) {
      poolGrad.addColorStop(0, `rgba(163, 230, 53, ${0.26 * alpha})`);
      poolGrad.addColorStop(0.65, hexToRgba(color, 0.18 * alpha));
      poolGrad.addColorStop(1, hexToRgba(color, 0.04 * alpha));
    } else {
      poolGrad.addColorStop(0, hexToRgba(color, 0.22 * alpha));
      poolGrad.addColorStop(0.7, hexToRgba(color, 0.12 * alpha));
      poolGrad.addColorStop(1, hexToRgba(color, 0.02 * alpha));
    }

    ctx.beginPath();
    ctx.arc(h.x, h.y, h.radius, 0, Math.PI * 2);
    ctx.fillStyle = poolGrad;
    ctx.fill();

    // Pulse damage telegraph wave
    if (h.pulseCountdown <= 5) {
      const pulseFrac = 1 - h.pulseCountdown / 5;
      ctx.beginPath();
      ctx.arc(h.x, h.y, h.radius * (0.4 + 0.6 * pulseFrac), 0, Math.PI * 2);
      ctx.strokeStyle = hexToRgba(color, 0.58 * (1 - pulseFrac * 0.45) * alpha);
      ctx.lineWidth = 2.2;
      ctx.stroke();
    }

    // Rotating dashed boundary
    ctx.translate(h.x, h.y);
    ctx.rotate(snapshot.tick * (h.isTier2 ? 0.022 : 0.012));
    ctx.setLineDash([10, 7]);
    ctx.beginPath();
    ctx.arc(0, 0, h.radius, 0, Math.PI * 2);
    ctx.strokeStyle = hexToRgba(color, 0.82 * alpha);
    ctx.lineWidth = h.isTier2 ? 2.8 : 2.2;
    ctx.stroke();

    if (h.isTier2) {
      ctx.rotate(-snapshot.tick * 0.048);
      ctx.setLineDash([5, 6]);
      ctx.beginPath();
      ctx.arc(0, 0, h.radius * 0.8, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(190, 242, 100, ${0.72 * alpha})`;
      ctx.lineWidth = 1.9;
      ctx.stroke();
    }
    ctx.restore();
  }
}

function drawDelayedEffects(
  ctx: CanvasRenderingContext2D,
  snapshot: Readonly<SimSnapshot>,
  colorMap: Map<string, string>,
): void {
  for (const de of snapshot.delayedEffects) {
    if (de.kind !== 'SHOCKWAVE_AFTERSHOCK') continue;
    const color = colorMap.get(de.warbandId) ?? '#fbbf24';
    const frac = 1 - de.ticksRemaining / CONFIG.effects.SHOCKWAVE.tier2AftershockDelayTicks;
    const contractR = de.radius * (1.0 - frac * 0.68);

    ctx.save();
    ctx.beginPath();
    ctx.arc(de.x, de.y, contractR, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(251, 191, 36, ${0.06 + frac * 0.12})`;
    ctx.fill();

    ctx.setLineDash([7, 5]);
    ctx.strokeStyle = hexToRgba(color, 0.45 + frac * 0.5);
    ctx.lineWidth = 2.2;
    ctx.stroke();
    ctx.restore();
  }
}

function drawUnderUnitEvents(
  ctx: CanvasRenderingContext2D,
  snapshot: Readonly<SimSnapshot>,
  colorMap: Map<string, string>,
): void {
  for (const ev of snapshot.visualEvents) {
    const progress = 1 - ev.ticksRemaining / Math.max(1, ev.maxTicks);
    const alpha = Math.max(0, 1 - progress);
    const color = colorMap.get(ev.warbandId) ?? '#f8fafc';

    if (ev.kind === 'SHOCKWAVE' || ev.kind === 'SHOCKWAVE_AFTERSHOCK') {
      const eased = 1 - Math.pow(1 - progress, 2.2);
      const curR = ev.radius * (0.18 + 0.82 * eased);
      const isAftershock = ev.kind === 'SHOCKWAVE_AFTERSHOCK';
      ctx.save();

      // Subtle blast fill wash
      ctx.beginPath();
      ctx.arc(ev.x, ev.y, curR, 0, Math.PI * 2);
      ctx.fillStyle = isAftershock
        ? `rgba(251, 191, 36, ${0.12 * alpha})`
        : hexToRgba(color, 0.08 * alpha);
      ctx.fill();

      // Primary crisp ring
      ctx.strokeStyle = hexToRgba(color, 0.94 * alpha);
      ctx.lineWidth = (isAftershock ? 4.8 : 3.8) * (1 - progress * 0.48);
      ctx.stroke();

      // Secondary inner ripple
      ctx.beginPath();
      ctx.arc(ev.x, ev.y, curR * 0.78, 0, Math.PI * 2);
      ctx.strokeStyle = isAftershock
        ? `rgba(253, 224, 71, ${0.85 * alpha})`
        : `rgba(255, 255, 255, ${0.62 * alpha})`;
      ctx.lineWidth = isAftershock ? 2.4 : 1.7;
      ctx.stroke();

      // Radial dust streaks
      const spokes = isAftershock ? 14 : 10;
      ctx.strokeStyle = isAftershock
        ? `rgba(254, 240, 138, ${0.85 * alpha})`
        : `rgba(255, 255, 255, ${0.72 * alpha})`;
      ctx.lineWidth = 1.9;
      ctx.lineCap = 'round';
      for (let i = 0; i < spokes; i++) {
        const a = (i * Math.PI * 2) / spokes + 0.18;
        const r0 = curR * 0.56;
        const r1 = curR * 1.08;
        ctx.beginPath();
        ctx.moveTo(ev.x + Math.cos(a) * r0, ev.y + Math.sin(a) * r0);
        ctx.lineTo(ev.x + Math.cos(a) * r1, ev.y + Math.sin(a) * r1);
        ctx.stroke();
      }
      ctx.restore();
    } else if (ev.kind === 'WARD_PULSE') {
      const curR = ev.radius * (0.25 + 0.75 * Math.sqrt(progress));
      ctx.save();
      traceHexagon(ctx, ev.x, ev.y, curR, progress * 0.45);
      ctx.fillStyle = `rgba(125, 211, 252, ${0.09 * alpha})`;
      ctx.fill();
      ctx.strokeStyle = `rgba(186, 230, 253, ${0.88 * alpha})`;
      ctx.lineWidth = 2.8;
      ctx.stroke();
      ctx.restore();
    } else if (ev.kind === 'SPAWN_MINIONS') {
      const curR = ev.radius * (0.4 + 0.6 * progress);
      ctx.save();
      ctx.setLineDash([4, 5]);
      ctx.beginPath();
      ctx.arc(ev.x, ev.y, curR, 0, Math.PI * 2);
      ctx.strokeStyle = hexToRgba(color, 0.78 * alpha);
      ctx.lineWidth = 2.2;
      ctx.stroke();
      ctx.restore();
    } else if (ev.kind === 'ACID_SPLASH') {
      const curR = ev.radius * (0.28 + 0.72 * Math.sqrt(progress));
      ctx.save();
      ctx.beginPath();
      ctx.arc(ev.x, ev.y, curR, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(132, 204, 22, ${0.24 * alpha})`;
      ctx.fill();
      ctx.strokeStyle = `rgba(190, 242, 100, ${0.92 * alpha})`;
      ctx.lineWidth = 2.6;
      ctx.stroke();
      ctx.restore();
    }
  }
}

function drawSiphonTethers(
  ctx: CanvasRenderingContext2D,
  snapshot: Readonly<SimSnapshot>,
  unitMap: Map<number, UnitEntity>,
  colorMap: Map<string, string>,
): void {
  for (const caster of snapshot.units) {
    const tethers =
      caster.tethers.length > 0
        ? caster.tethers
        : caster.tetherTicksRemaining > 0 && caster.tetherTargetId !== null
          ? [{ targetId: caster.tetherTargetId, convertOverhealToShield: false }]
          : [];

    if (tethers.length === 0) continue;
    const color = colorMap.get(caster.warbandId) ?? '#c084fc';
    const isTwin = tethers.length > 1 || tethers.some((t) => t.convertOverhealToShield);

    for (let tIdx = 0; tIdx < tethers.length; tIdx++) {
      const tether = tethers[tIdx];
      const target = unitMap.get(tether.targetId);
      if (!target) continue;

      const dx = caster.x - target.x;
      const dy = caster.y - target.y;
      const len = Math.hypot(dx, dy) || 1;
      const perpX = -dy / len;
      const perpY = dx / len;
      const waveAmp = Math.sin(snapshot.tick * 0.22 + tIdx * 2) * Math.min(14, len * 0.08);
      const ctrlX = (target.x + caster.x) * 0.5 + perpX * waveAmp;
      const ctrlY = (target.y + caster.y) * 0.5 + perpY * waveAmp;

      ctx.save();
      // Outer soft glow beam
      ctx.beginPath();
      ctx.moveTo(target.x, target.y);
      ctx.quadraticCurveTo(ctrlX, ctrlY, caster.x, caster.y);
      ctx.strokeStyle = hexToRgba(color, 0.32);
      ctx.lineWidth = isTwin ? 8 : 6.5;
      ctx.lineCap = 'round';
      ctx.stroke();

      // Inner luminous tether core
      ctx.beginPath();
      ctx.moveTo(target.x, target.y);
      ctx.quadraticCurveTo(ctrlX, ctrlY, caster.x, caster.y);
      ctx.strokeStyle = isTwin ? 'rgba(186, 230, 253, 0.92)' : hexToRgba(color, 0.95);
      ctx.lineWidth = isTwin ? 2.6 : 2.1;
      ctx.stroke();

      // Animated energy beads flowing from victim -> caster
      const beadCount = 4;
      for (let b = 0; b < beadCount; b++) {
        const u = ((snapshot.tick * 0.032 + b / beadCount) % 1 + 1) % 1;
        const inv = 1 - u;
        const bx = inv * inv * target.x + 2 * inv * u * ctrlX + u * u * caster.x;
        const by = inv * inv * target.y + 2 * inv * u * ctrlY + u * u * caster.y;

        ctx.beginPath();
        ctx.arc(bx, by, isTwin ? 4 : 3.3, 0, Math.PI * 2);
        ctx.fillStyle = isTwin ? '#e0f2fe' : '#ffffff';
        ctx.fill();
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }
      ctx.restore();
    }
  }
}

function drawUnit(
  ctx: CanvasRenderingContext2D,
  u: UnitEntity,
  color: string,
  faction: FactionId,
  tick: number,
): void {
  // Smooth spring attack lunge + knockback recoil displacement
  let lungeOffset = 0;
  if (u.lungeTicks > 0) {
    const t = u.lungeTicks / Math.max(1, CONFIG.sim.meleeLungeTicks);
    lungeOffset = Math.sin(t * Math.PI) * (u.chassis === 'ARCANIST' ? 4.5 : 8.5);
  }
  let recoilX = 0;
  let recoilY = 0;
  if (u.recoilTicks > 0) {
    const rt = u.recoilTicks / 12;
    const recoilDist = Math.sin(rt * Math.PI * 0.85) * 6.5;
    recoilX = Math.cos(u.recoilAngle) * recoilDist;
    recoilY = Math.sin(u.recoilAngle) * recoilDist;
  }

  const drawX = u.x + Math.cos(u.angle) * lungeOffset + recoilX;
  const drawY = u.y + Math.sin(u.angle) * lungeOffset + recoilY;

  ctx.save();

  // Periodic Rune Telegraph Ring (0.4s = 24 ticks before ON_EVERY_5S triggers)
  if (!u.isMinion && u.runes.length > 0) {
    for (let i = 0; i < u.runes.length; i++) {
      const rune = u.runes[i];
      const cd = u.runeCooldowns[i] ?? 0;
      if (rune.trigger === 'ON_EVERY_5S' && cd > 0 && cd <= TELEGRAPH_TICKS) {
        const charge = 1 - cd / TELEGRAPH_TICKS; // 0 -> 1 right at cast
        const ringR = u.radius + 4 + charge * 13;
        const teleColor = EFFECT_TELEGRAPH_COLOR[rune.effect] ?? '#fbbf24';
        ctx.beginPath();
        ctx.arc(drawX, drawY, ringR, 0, Math.PI * 2);
        ctx.strokeStyle = hexToRgba(teleColor, 0.25 + charge * 0.65);
        ctx.lineWidth = 1.6 + charge * 1.4;
        ctx.stroke();

        // Inner progress arc
        ctx.beginPath();
        ctx.arc(drawX, drawY, u.radius + 3, -Math.PI / 2, -Math.PI / 2 + charge * Math.PI * 2);
        ctx.strokeStyle = teleColor;
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    }
  }

  // Clockwork Guild Overclocked Capacitor speed-burst aura
  if (u.overclockTicks > 0) {
    ctx.save();
    ctx.translate(drawX, drawY);
    ctx.rotate(tick * 0.08);
    ctx.beginPath();
    ctx.arc(0, 0, u.radius + 8, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.72)';
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 4]);
    ctx.stroke();
    ctx.restore();
  }

  // WARD_PULSE shimmering hexagonal ward halo (Tier II Aegis Surge adds dual gold hex)
  if (u.shieldHp > 0) {
    const shimmer = 0.72 + Math.sin(tick * 0.22 + u.id) * 0.2;
    ctx.save();
    traceHexagon(ctx, drawX, drawY, u.radius + 6.5, tick * 0.025);
    ctx.fillStyle = u.shieldAegisTier2
      ? `rgba(103, 232, 249, ${0.1 * shimmer})`
      : `rgba(125, 211, 252, ${0.07 * shimmer})`;
    ctx.fill();
    ctx.strokeStyle = u.shieldAegisTier2
      ? `rgba(103, 232, 249, ${0.95 * shimmer})`
      : `rgba(125, 211, 252, ${0.88 * shimmer})`;
    ctx.lineWidth = u.shieldAegisTier2 ? 2.6 : 2.1;
    ctx.stroke();

    if (u.shieldAegisTier2) {
      traceHexagon(ctx, drawX, drawY, u.radius + 10.5, -tick * 0.032);
      ctx.strokeStyle = `rgba(250, 204, 21, ${0.78 * shimmer})`;
      ctx.lineWidth = 1.8;
      ctx.stroke();
    }
    ctx.restore();
  }

  // Barrow Court SOUL_SHACKLE spectral chain ring orbiting cursed enemy
  if (u.soulShackleTicks > 0) {
    ctx.save();
    ctx.translate(drawX, drawY);
    ctx.rotate(-tick * 0.06);
    ctx.setLineDash([7, 4]);
    ctx.beginPath();
    ctx.arc(0, 0, u.radius + 7, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(192, 132, 252, 0.94)';
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.restore();
  }

  // Flesh-Weavers ACID_BILE corrosive armor-break ring
  if (u.armorBreakTicks > 0) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(drawX, drawY, u.radius + 3.8, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(163, 230, 53, 0.88)';
    ctx.lineWidth = 2.1;
    ctx.setLineDash([3, 3]);
    ctx.stroke();
    ctx.restore();
  }

  // SKIRMISHER kinetic velocity wake
  if (!u.isMinion && u.chassis === 'SKIRMISHER') {
    const speed = Math.hypot(u.vx, u.vy);
    if (speed > 18) {
      const trailLen = u.swiftStepTicks > 0 ? Math.min(36, speed * 0.24) : Math.min(20, speed * 0.14);
      const tx = drawX - (u.vx / speed) * trailLen;
      const ty = drawY - (u.vy / speed) * trailLen;
      const trailGrad = ctx.createLinearGradient(drawX, drawY, tx, ty);
      trailGrad.addColorStop(
        0,
        u.swiftStepTicks > 0 ? 'rgba(254, 243, 199, 0.65)' : hexToRgba(color, 0.45),
      );
      trailGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.beginPath();
      ctx.moveTo(drawX, drawY);
      ctx.lineTo(tx, ty);
      ctx.strokeStyle = trailGrad;
      ctx.lineWidth = u.swiftStepTicks > 0 ? 4.5 : 2.8;
      ctx.lineCap = 'round';
      ctx.stroke();
    }
  }

  ctx.translate(drawX, drawY);
  ctx.rotate(u.angle);

  drawFactionUnitBody(ctx, u, faction, color, tick);

  ctx.restore();

  // Overhead HP & Shield bar
  const showBars = u.hp < u.maxHp || u.shieldHp > 0;
  if (showBars) {
    const barW = u.isMinion ? 16 : Math.max(26, u.radius * 1.8);
    const barH = u.isMinion ? 3 : 4;
    const bx = drawX - barW * 0.5;
    const by = drawY - u.radius - 12;

    ctx.fillStyle = 'rgba(11, 14, 20, 0.88)';
    ctx.fillRect(bx - 1, by - 1, barW + 2, barH + 2);

    const hpFrac = Math.max(0, Math.min(1, u.hp / Math.max(1, u.maxHp)));
    ctx.fillStyle = hpFrac < 0.4 ? '#f87171' : '#34d399';
    ctx.fillRect(bx, by, barW * hpFrac, barH);

    if (u.shieldHp > 0) {
      const shieldFrac = Math.max(0, Math.min(1, u.shieldHp / Math.max(1, u.maxHp * 0.6)));
      ctx.fillStyle = u.shieldAegisTier2 ? '#fde047' : '#7dd3fc';
      ctx.fillRect(bx, by - 3.2, barW * shieldFrac, 2.3);
    }
  }
}

function drawProjectiles(
  ctx: CanvasRenderingContext2D,
  snapshot: Readonly<SimSnapshot>,
  colorMap: Map<string, string>,
): void {
  for (const p of snapshot.projectiles) {
    const color = colorMap.get(p.warbandId) ?? '#f8fafc';
    const angle = Math.atan2(p.vy, p.vx);

    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(angle);

    if (p.kind === 'ACID_BILE') {
      const wakeGrad = ctx.createLinearGradient(p.radius, 0, -p.radius * 3.2, 0);
      wakeGrad.addColorStop(0, 'rgba(163, 230, 53, 0.85)');
      wakeGrad.addColorStop(1, 'rgba(132, 204, 22, 0)');
      ctx.beginPath();
      ctx.moveTo(p.radius, 0);
      ctx.lineTo(-p.radius * 3.2, 0);
      ctx.strokeStyle = wakeGrad;
      ctx.lineWidth = p.radius * 1.5;
      ctx.lineCap = 'round';
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(0, 0, p.radius, 0, Math.PI * 2);
      ctx.fillStyle = '#bef264';
      ctx.fill();
      ctx.strokeStyle = '#3f6212';
      ctx.lineWidth = 1.8;
      ctx.stroke();
    } else {
      const wakeGrad = ctx.createLinearGradient(p.radius, 0, -p.radius * 3.4, 0);
      wakeGrad.addColorStop(0, hexToRgba(color, 0.85));
      wakeGrad.addColorStop(1, hexToRgba(color, 0));
      ctx.beginPath();
      ctx.moveTo(p.radius * 1.2, 0);
      ctx.lineTo(-p.radius * 3.4, 0);
      ctx.strokeStyle = wakeGrad;
      ctx.lineWidth = p.radius * 1.3;
      ctx.lineCap = 'round';
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(p.radius * 1.6, 0);
      ctx.lineTo(0, -p.radius * 0.72);
      ctx.lineTo(-p.radius * 1.15, 0);
      ctx.lineTo(0, p.radius * 0.72);
      ctx.closePath();
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }

    ctx.restore();
  }
}

function drawOverUnitEvents(
  ctx: CanvasRenderingContext2D,
  snapshot: Readonly<SimSnapshot>,
  colorMap: Map<string, string>,
): void {
  for (const ev of snapshot.visualEvents) {
    const progress = 1 - ev.ticksRemaining / Math.max(1, ev.maxTicks);
    const alpha = Math.max(0, 1 - progress);
    const color = colorMap.get(ev.warbandId) ?? '#f8fafc';

    if (ev.kind === 'SHIELD_BLOCK' && ev.angle !== undefined) {
      const halfArc = CONFIG.chassis.VANGUARD.frontShieldArcRad * 0.56;
      ctx.save();
      ctx.beginPath();
      ctx.arc(ev.x, ev.y, ev.radius + progress * 10, ev.angle - halfArc, ev.angle + halfArc);
      ctx.strokeStyle = `rgba(103, 232, 249, ${0.85 * alpha})`;
      ctx.lineWidth = 5;
      ctx.lineCap = 'round';
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(ev.x, ev.y, ev.radius + progress * 7, ev.angle - halfArc * 0.85, ev.angle + halfArc * 0.85);
      ctx.strokeStyle = `rgba(254, 240, 138, ${0.98 * alpha})`;
      ctx.lineWidth = 2.6;
      ctx.stroke();
      ctx.restore();
    } else if (ev.kind === 'MELEE_SLASH' && ev.angle !== undefined) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(ev.x, ev.y, ev.radius + progress * 3, ev.angle - 0.72, ev.angle + 0.72);
      ctx.strokeStyle = `rgba(255, 255, 255, ${0.78 * alpha})`;
      ctx.lineWidth = 2.6 * (1 - progress * 0.4);
      ctx.lineCap = 'round';
      ctx.stroke();
      ctx.restore();
    } else if (ev.kind === 'SIPHON_BURST' && ev.tx !== undefined && ev.ty !== undefined) {
      ctx.save();
      ctx.setLineDash([7, 5]);
      ctx.beginPath();
      ctx.moveTo(ev.x, ev.y);
      ctx.lineTo(ev.tx, ev.ty);
      ctx.strokeStyle = hexToRgba(color, 0.92 * alpha);
      ctx.lineWidth = 3.4;
      ctx.stroke();
      ctx.restore();
    } else if (ev.kind === 'SOUL_SHACKLE' && ev.tx !== undefined && ev.ty !== undefined) {
      // Spectral violet chain links from caster to victim
      ctx.save();
      const dx = ev.tx - ev.x;
      const dy = ev.ty - ev.y;
      const dist = Math.hypot(dx, dy) || 1;
      const angle = Math.atan2(dy, dx);
      const links = Math.max(3, Math.floor(dist / 16));

      ctx.strokeStyle = `rgba(192, 132, 252, ${0.92 * alpha})`;
      ctx.lineWidth = 2.2;
      for (let i = 0; i < links; i++) {
        const frac = (i + 0.5) / links;
        const lx = ev.x + dx * frac;
        const ly = ev.y + dy * frac;
        ctx.save();
        ctx.translate(lx, ly);
        ctx.rotate(angle);
        ctx.beginPath();
        ctx.ellipse(0, 0, 6.5, 3, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      ctx.beginPath();
      ctx.arc(ev.tx, ev.ty, ev.radius * (1.25 - 0.35 * progress), 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(216, 180, 254, ${0.9 * alpha})`;
      ctx.lineWidth = 2.6;
      ctx.stroke();
      ctx.restore();
    } else if (ev.kind === 'ARC_TESLA' && ev.points && ev.points.length >= 2) {
      // Multi-segment jagged chain lightning across jumped targets
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(ev.points[0].x, ev.points[0].y);
      for (let i = 1; i < ev.points.length; i++) {
        const p0 = ev.points[i - 1];
        const p1 = ev.points[i];
        const dx = p1.x - p0.x;
        const dy = p1.y - p0.y;
        const len = Math.hypot(dx, dy) || 1;
        const perpX = -dy / len;
        const perpY = dx / len;
        const segments = 4;
        for (let s = 1; s < segments; s++) {
          const t = s / segments;
          const jitter = ((s + i + snapshot.tick) % 2 === 0 ? 1 : -1) * Math.min(14, len * 0.14);
          ctx.lineTo(p0.x + dx * t + perpX * jitter, p0.y + dy * t + perpY * jitter);
        }
        ctx.lineTo(p1.x, p1.y);
      }

      ctx.strokeStyle = `rgba(56, 189, 248, ${0.42 * alpha})`;
      ctx.lineWidth = 9;
      ctx.lineJoin = 'round';
      ctx.stroke();

      ctx.strokeStyle = `rgba(56, 189, 248, ${0.95 * alpha})`;
      ctx.lineWidth = 4;
      ctx.stroke();

      ctx.strokeStyle = `rgba(240, 249, 255, ${0.98 * alpha})`;
      ctx.lineWidth = 1.8;
      ctx.stroke();

      for (let i = 1; i < ev.points.length; i++) {
        ctx.beginPath();
        ctx.arc(ev.points[i].x, ev.points[i].y, 9 * alpha + 3, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(186, 230, 253, ${0.88 * alpha})`;
        ctx.fill();
      }
      ctx.restore();
    }
  }
}

function drawSuddenDeathOverlay(
  ctx: CanvasRenderingContext2D,
  snapshot: Readonly<SimSnapshot>,
): void {
  if (snapshot.safeZoneRadius >= snapshot.arenaRadius - 0.5) return;

  const R = snapshot.arenaRadius;
  const safeR = Math.max(1, snapshot.safeZoneRadius);
  const pulse = 0.85 + Math.sin(snapshot.tick * 0.12) * 0.15;

  ctx.save();
  // Animated crimson-violet radial miasma band covering unsafe outer ring
  const miasmaGrad = ctx.createRadialGradient(0, 0, safeR * 0.98, 0, 0, R);
  miasmaGrad.addColorStop(0, `rgba(239, 68, 68, ${0.34 * pulse})`);
  miasmaGrad.addColorStop(0.45, `rgba(153, 27, 27, ${0.28 * pulse})`);
  miasmaGrad.addColorStop(1, `rgba(88, 28, 135, ${0.36 * pulse})`);

  ctx.beginPath();
  ctx.arc(0, 0, R, 0, Math.PI * 2, false);
  ctx.arc(0, 0, safeR, 0, Math.PI * 2, true);
  ctx.fillStyle = miasmaGrad;
  ctx.fill();

  // Crisp inner danger rim glow
  ctx.beginPath();
  ctx.arc(0, 0, safeR, 0, Math.PI * 2);
  ctx.strokeStyle = `rgba(248, 113, 113, ${0.32 * pulse})`;
  ctx.lineWidth = 9;
  ctx.stroke();

  ctx.setLineDash([14, 8]);
  ctx.lineDashOffset = -snapshot.tick * 1.1;
  ctx.beginPath();
  ctx.arc(0, 0, safeR, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(252, 165, 165, 0.95)';
  ctx.lineWidth = 2.8;
  ctx.stroke();
  ctx.restore();
}

function drawDebugOverlay(
  ctx: CanvasRenderingContext2D,
  snapshot: Readonly<SimSnapshot>,
  unitMap: Map<number, UnitEntity>,
  colorMap: Map<string, string>,
): void {
  ctx.save();
  for (const u of snapshot.units) {
    const color = colorMap.get(u.warbandId) ?? '#94a3b8';

    ctx.beginPath();
    ctx.arc(u.x, u.y, u.radius, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.lineWidth = 1;
    ctx.stroke();

    if (u.lastTargetId !== null) {
      const t = unitMap.get(u.lastTargetId);
      if (t) {
        ctx.beginPath();
        ctx.moveTo(u.x, u.y);
        ctx.lineTo(t.x, t.y);
        ctx.strokeStyle = hexToRgba(color, 0.35);
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }

    ctx.fillStyle = 'rgba(226, 232, 240, 0.78)';
    ctx.font = '10px "JetBrains Mono", monospace';
    ctx.fillText(`#${u.id}`, u.x + u.radius + 3, u.y - 3);
  }
  ctx.restore();
}
