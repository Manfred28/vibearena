import { CONFIG } from '../config.ts';
import type { SimSnapshot, UnitEntity } from '../sim/types.ts';

export interface RenderOptions {
  showDebug: boolean;
}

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

/**
 * Stateless HTML5 Canvas 2D renderer.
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

  // Outer void background
  ctx.fillStyle = '#0c1016';
  ctx.fillRect(0, 0, width, height);

  const padding = 28;
  const usable = Math.max(120, Math.min(width, height) - padding * 2);
  const scale = usable / (snapshot.arenaRadius * 2);
  const cx = width * 0.5;
  const cy = height * 0.5;

  ctx.translate(cx, cy);
  ctx.scale(scale, scale);

  const colorMap = new Map<string, string>();
  for (const wb of snapshot.warbands) {
    colorMap.set(wb.id, wb.color);
  }
  const unitMap = new Map<number, UnitEntity>();
  for (const u of snapshot.units) {
    unitMap.set(u.id, u);
  }

  // 1. Arena battleground surface
  drawArenaFloor(ctx, snapshot);

  // 2. Ground Hazard Zones (MIASMA_POOL)
  drawHazardZones(ctx, snapshot, colorMap);

  // 3. Expanding / Pulse Visual Events (under units for rings)
  drawUnderUnitEvents(ctx, snapshot, colorMap);

  // 4. Active SIPHON_TETHER links
  drawSiphonTethers(ctx, snapshot, unitMap, colorMap);

  // 5. Debug Overlay (targeting lines, hitboxes) if toggled on
  if (options.showDebug) {
    drawDebugOverlay(ctx, snapshot, unitMap, colorMap);
  }

  // 6. Units (minions first, then base chassis so heroes stay crisp on top)
  for (const u of snapshot.units) {
    if (u.isMinion) {
      drawUnit(ctx, u, colorMap.get(u.warbandId) ?? '#94a3b8');
    }
  }
  for (const u of snapshot.units) {
    if (!u.isMinion) {
      drawUnit(ctx, u, colorMap.get(u.warbandId) ?? '#94a3b8');
    }
  }

  // 7. Projectiles (Arcane Bolts)
  drawProjectiles(ctx, snapshot, colorMap);

  // 8. Over-unit effects (shield blocks, melee flashes, siphon bursts)
  drawOverUnitEvents(ctx, snapshot, colorMap);

  // 9. Sudden Death Closing Miasma ring overlay
  drawSuddenDeathOverlay(ctx, snapshot);

  ctx.restore();
}

function drawArenaFloor(ctx: CanvasRenderingContext2D, snapshot: Readonly<SimSnapshot>): void {
  const R = snapshot.arenaRadius;

  // Main arena disc
  const grad = ctx.createRadialGradient(0, 0, R * 0.08, 0, 0, R);
  grad.addColorStop(0, '#19222d');
  grad.addColorStop(0.75, '#131a23');
  grad.addColorStop(1, '#0f151d');

  ctx.beginPath();
  ctx.arc(0, 0, R, 0, Math.PI * 2);
  ctx.fillStyle = grad;
  ctx.fill();

  // Concentric range rings
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
  ctx.lineWidth = 1.5;
  for (const ringR of [150, 300, 450]) {
    ctx.beginPath();
    ctx.arc(0, 0, ringR, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Soft perimeter steer boundary ring
  ctx.save();
  ctx.setLineDash([8, 10]);
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(0, 0, R - CONFIG.arena.wallSteerMargin, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // Wedge deployment sector dividers
  const n = snapshot.warbands.length;
  if (n >= 2) {
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.07)';
    ctx.lineWidth = 1.5;
    for (let i = 0; i < n; i++) {
      const dividerAngle = (2 * Math.PI * (i + 0.5)) / n - Math.PI / 2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(dividerAngle) * 70, Math.sin(dividerAngle) * 70);
      ctx.lineTo(Math.cos(dividerAngle) * R, Math.sin(dividerAngle) * R);
      ctx.stroke();
    }

    // Subtle faction wedge perimeter arcs
    for (let i = 0; i < n; i++) {
      const wb = snapshot.warbands[i];
      const wedgeCenter = (2 * Math.PI * i) / n - Math.PI / 2;
      const halfArc = (Math.PI / n) * 0.42;
      ctx.beginPath();
      ctx.arc(0, 0, R - 4, wedgeCenter - halfArc, wedgeCenter + halfArc);
      ctx.strokeStyle = hexToRgba(wb.color, 0.45);
      ctx.lineWidth = 4;
      ctx.stroke();
    }
  }

  // Center crosshairs
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(-14, 0);
  ctx.lineTo(14, 0);
  ctx.moveTo(0, -14);
  ctx.lineTo(0, 14);
  ctx.stroke();

  // Outer arena rim
  ctx.beginPath();
  ctx.arc(0, 0, R, 0, Math.PI * 2);
  ctx.strokeStyle = '#314154';
  ctx.lineWidth = 3;
  ctx.stroke();
}

function drawHazardZones(
  ctx: CanvasRenderingContext2D,
  snapshot: Readonly<SimSnapshot>,
  colorMap: Map<string, string>,
): void {
  for (const h of snapshot.hazards) {
    const color = colorMap.get(h.warbandId) ?? '#84cc16';
    const fadeOut = Math.min(1, h.ticksRemaining / 30);
    const fadeIn = Math.min(1, (h.maxTicks - h.ticksRemaining + 1) / 10);
    const alpha = fadeIn * fadeOut;

    ctx.save();
    // Translucent tinted pool
    ctx.beginPath();
    ctx.arc(h.x, h.y, h.radius, 0, Math.PI * 2);
    ctx.fillStyle = hexToRgba(color, 0.14 * alpha);
    ctx.fill();

    // Inner toxic shimmer
    ctx.beginPath();
    ctx.arc(h.x, h.y, h.radius * 0.65, 0, Math.PI * 2);
    ctx.fillStyle = hexToRgba(color, 0.08 * alpha);
    ctx.fill();

    // Pulse telegraph ring right before each 15-tick pulse
    if (h.pulseCountdown <= 4) {
      const pulseFrac = 1 - h.pulseCountdown / 4;
      ctx.beginPath();
      ctx.arc(h.x, h.y, h.radius * (0.45 + 0.55 * pulseFrac), 0, Math.PI * 2);
      ctx.strokeStyle = hexToRgba(color, 0.45 * (1 - pulseFrac * 0.5) * alpha);
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // Dashed perimeter (L1 required tell)
    ctx.translate(h.x, h.y);
    ctx.rotate(snapshot.tick * 0.012);
    ctx.setLineDash([10, 7]);
    ctx.beginPath();
    ctx.arc(0, 0, h.radius, 0, Math.PI * 2);
    ctx.strokeStyle = hexToRgba(color, 0.78 * alpha);
    ctx.lineWidth = 2.4;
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

    if (ev.kind === 'SHOCKWAVE') {
      const curR = ev.radius * (0.2 + 0.8 * Math.sqrt(progress));
      ctx.save();
      // Expanding crisp ring
      ctx.beginPath();
      ctx.arc(ev.x, ev.y, curR, 0, Math.PI * 2);
      ctx.strokeStyle = hexToRgba(color, 0.9 * alpha);
      ctx.lineWidth = 3.5 * (1 - progress * 0.5);
      ctx.stroke();

      // Secondary crisp white ring
      ctx.beginPath();
      ctx.arc(ev.x, ev.y, curR * 0.88, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(255, 255, 255, ${0.55 * alpha})`;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Brief radial impulse lines (L1 required tell)
      const spokes = 8;
      ctx.strokeStyle = `rgba(255, 255, 255, ${0.8 * alpha})`;
      ctx.lineWidth = 2;
      for (let i = 0; i < spokes; i++) {
        const a = (i * Math.PI * 2) / spokes + 0.2;
        const r0 = curR * 0.62;
        const r1 = curR * 1.04;
        ctx.beginPath();
        ctx.moveTo(ev.x + Math.cos(a) * r0, ev.y + Math.sin(a) * r0);
        ctx.lineTo(ev.x + Math.cos(a) * r1, ev.y + Math.sin(a) * r1);
        ctx.stroke();
      }
      ctx.restore();
    } else if (ev.kind === 'WARD_PULSE') {
      const curR = ev.radius * (0.25 + 0.75 * progress);
      ctx.save();
      ctx.beginPath();
      ctx.arc(ev.x, ev.y, curR, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(125, 211, 252, ${0.1 * alpha})`;
      ctx.fill();
      ctx.strokeStyle = `rgba(186, 230, 253, ${0.85 * alpha})`;
      ctx.lineWidth = 2.8;
      ctx.stroke();
      ctx.restore();
    } else if (ev.kind === 'SPAWN_MINIONS') {
      const curR = ev.radius * (0.4 + 0.6 * progress);
      ctx.save();
      ctx.setLineDash([4, 5]);
      ctx.beginPath();
      ctx.arc(ev.x, ev.y, curR, 0, Math.PI * 2);
      ctx.strokeStyle = hexToRgba(color, 0.75 * alpha);
      ctx.lineWidth = 2;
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
    if (caster.tetherTicksRemaining <= 0 || caster.tetherTargetId === null) continue;
    const target = unitMap.get(caster.tetherTargetId);
    if (!target) continue;

    const color = colorMap.get(caster.warbandId) ?? '#c084fc';
    const mx = (caster.x + target.x) * 0.5;
    const my = (caster.y + target.y) * 0.5;
    const pulse = 5.5 + Math.sin(snapshot.tick * 0.35) * 2.2;

    ctx.save();
    // Dashed tether line (L1 required tell)
    ctx.setLineDash([8, 6]);
    ctx.lineDashOffset = snapshot.tick * 1.4;
    ctx.beginPath();
    ctx.moveTo(caster.x, caster.y);
    ctx.lineTo(target.x, target.y);
    ctx.strokeStyle = hexToRgba(color, 0.9);
    ctx.lineWidth = 2.8;
    ctx.stroke();

    // Inner bright core
    ctx.setLineDash([4, 10]);
    ctx.beginPath();
    ctx.moveTo(caster.x, caster.y);
    ctx.lineTo(target.x, target.y);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.7)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.setLineDash([]);

    // Pulsing midpoint diamond marker
    ctx.translate(mx, my);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.fillRect(-pulse * 0.7, -pulse * 0.7, pulse * 1.4, pulse * 1.4);
    ctx.strokeRect(-pulse * 0.7, -pulse * 0.7, pulse * 1.4, pulse * 1.4);
    ctx.restore();
  }
}

function drawUnit(ctx: CanvasRenderingContext2D, u: UnitEntity, color: string): void {
  const lungeOffset = u.lungeTicks > 0 ? (u.lungeTicks / CONFIG.sim.meleeLungeTicks) * 5.5 : 0;
  const drawX = u.x + Math.cos(u.angle) * lungeOffset;
  const drawY = u.y + Math.sin(u.angle) * lungeOffset;

  ctx.save();

  // WARD_PULSE outer halo ring when shielded (L1 required tell)
  if (u.shieldHp > 0) {
    ctx.beginPath();
    ctx.arc(drawX, drawY, u.radius + 5.5, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.88)';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(drawX, drawY, u.radius + 8.5, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(186, 230, 253, 0.28)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  // SKIRMISHER subtle velocity trail (L1 required tell)
  if (!u.isMinion && u.chassis === 'SKIRMISHER') {
    const speed = Math.hypot(u.vx, u.vy);
    if (speed > 18) {
      const trailLen = u.swiftStepTicks > 0 ? Math.min(34, speed * 0.22) : Math.min(18, speed * 0.13);
      const tx = drawX - (u.vx / speed) * trailLen;
      const ty = drawY - (u.vy / speed) * trailLen;
      ctx.beginPath();
      ctx.moveTo(drawX, drawY);
      ctx.lineTo(tx, ty);
      ctx.strokeStyle =
        u.swiftStepTicks > 0 ? 'rgba(255, 255, 255, 0.55)' : hexToRgba(color, 0.35);
      ctx.lineWidth = u.swiftStepTicks > 0 ? 4 : 2.5;
      ctx.lineCap = 'round';
      ctx.stroke();
    }
  }

  ctx.translate(drawX, drawY);
  ctx.rotate(u.angle);

  const fillColor = u.hitFlashTicks > 0 ? '#ffffff' : color;

  if (u.isMinion) {
    // Swarmling: compact dart triangle
    const r = u.radius;
    ctx.beginPath();
    ctx.moveTo(r * 1.25, 0);
    ctx.lineTo(-r * 0.9, -r * 0.85);
    ctx.lineTo(-r * 0.45, 0);
    ctx.lineTo(-r * 0.9, r * 0.85);
    ctx.closePath();
    ctx.fillStyle = fillColor;
    ctx.fill();
    ctx.strokeStyle = '#0c1016';
    ctx.lineWidth = 1.6;
    ctx.stroke();
  } else if (u.chassis === 'VANGUARD') {
    // VANGUARD: Large armored circle with thick curved 120° front Tower Shield arc
    const r = u.radius;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fillStyle = fillColor;
    ctx.fill();
    ctx.strokeStyle = '#0c1016';
    ctx.lineWidth = 2.4;
    ctx.stroke();

    // Inner dark pauldron ring
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.62, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(12, 16, 22, 0.34)';
    ctx.fill();

    // Directional core notch
    ctx.beginPath();
    ctx.moveTo(r * 0.15, -4);
    ctx.lineTo(r * 0.65, 0);
    ctx.lineTo(r * 0.15, 4);
    ctx.closePath();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.fill();

    // Thick curved 120° front Tower Shield arc
    const halfArc = CONFIG.chassis.VANGUARD.frontShieldArcRad * 0.5;
    ctx.beginPath();
    ctx.arc(0, 0, r + 2.5, -halfArc, halfArc);
    ctx.strokeStyle = u.shieldBlockFlashTicks > 0 ? '#fef08a' : '#e2e8f0';
    ctx.lineWidth = u.shieldBlockFlashTicks > 0 ? 6.5 : 5;
    ctx.lineCap = 'round';
    ctx.stroke();
  } else if (u.chassis === 'SKIRMISHER') {
    // SKIRMISHER: Sleek directional chevron
    const r = u.radius;
    ctx.beginPath();
    ctx.moveTo(r * 1.3, 0);
    ctx.lineTo(-r * 0.95, -r * 0.95);
    ctx.lineTo(-r * 0.35, 0);
    ctx.lineTo(-r * 0.95, r * 0.95);
    ctx.closePath();
    ctx.fillStyle = fillColor;
    ctx.fill();
    ctx.strokeStyle = u.swiftStepTicks > 0 ? '#fef3c7' : '#0c1016';
    ctx.lineWidth = u.swiftStepTicks > 0 ? 2.4 : 2;
    ctx.stroke();

    // Center ridge highlight
    ctx.beginPath();
    ctx.moveTo(r * 0.85, 0);
    ctx.lineTo(-r * 0.2, 0);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)';
    ctx.lineWidth = 1.6;
    ctx.stroke();
  } else {
    // ARCANIST: Circle with glowing inner diamond core
    const r = u.radius;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fillStyle = fillColor;
    ctx.fill();
    ctx.strokeStyle = '#0c1016';
    ctx.lineWidth = 2.2;
    ctx.stroke();

    // Inner dark robe circle
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.72, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(12, 16, 22, 0.45)';
    ctx.fill();

    // Glowing inner diamond core (L1 required tell)
    const d = r * 0.56;
    ctx.beginPath();
    ctx.moveTo(d * 1.15, 0);
    ctx.lineTo(0, -d * 0.78);
    ctx.lineTo(-d * 0.9, 0);
    ctx.lineTo(0, d * 0.78);
    ctx.closePath();
    ctx.fillStyle = '#f8fafc';
    ctx.fill();
    ctx.strokeStyle = hexToRgba(color, 0.95);
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  ctx.restore();

  // Compact overhead HP + Shield bar (only shown when damaged or shielded, or always for non-minions below full)
  const showBars = u.hp < u.maxHp || u.shieldHp > 0;
  if (showBars) {
    const barW = u.isMinion ? 16 : Math.max(24, u.radius * 1.75);
    const barH = u.isMinion ? 3 : 4;
    const bx = drawX - barW * 0.5;
    const by = drawY - u.radius - 11;

    ctx.fillStyle = 'rgba(10, 14, 20, 0.85)';
    ctx.fillRect(bx - 1, by - 1, barW + 2, barH + 2);

    const hpFrac = Math.max(0, Math.min(1, u.hp / Math.max(1, u.maxHp)));
    ctx.fillStyle = hpFrac < 0.4 ? '#f87171' : '#34d399';
    ctx.fillRect(bx, by, barW * hpFrac, barH);

    if (u.shieldHp > 0) {
      const shieldFrac = Math.max(0, Math.min(1, u.shieldHp / Math.max(1, u.maxHp * 0.6)));
      ctx.fillStyle = '#7dd3fc';
      ctx.fillRect(bx, by - 3, barW * shieldFrac, 2.2);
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

    // Motion wake
    ctx.beginPath();
    ctx.moveTo(p.radius * 1.3, 0);
    ctx.lineTo(-p.radius * 2.8, 0);
    ctx.strokeStyle = hexToRgba(color, 0.6);
    ctx.lineWidth = p.radius * 1.25;
    ctx.lineCap = 'round';
    ctx.stroke();

    // Crisp lance diamond tip
    ctx.beginPath();
    ctx.moveTo(p.radius * 1.5, 0);
    ctx.lineTo(0, -p.radius * 0.7);
    ctx.lineTo(-p.radius * 1.1, 0);
    ctx.lineTo(0, p.radius * 0.7);
    ctx.closePath();
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.6;
    ctx.stroke();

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
      const halfArc = CONFIG.chassis.VANGUARD.frontShieldArcRad * 0.52;
      ctx.save();
      ctx.beginPath();
      ctx.arc(ev.x, ev.y, ev.radius + progress * 8, ev.angle - halfArc, ev.angle + halfArc);
      ctx.strokeStyle = `rgba(254, 240, 138, ${0.95 * alpha})`;
      ctx.lineWidth = 3.5;
      ctx.lineCap = 'round';
      ctx.stroke();
      ctx.restore();
    } else if (ev.kind === 'MELEE_SLASH' && ev.angle !== undefined) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(ev.x, ev.y, ev.radius, ev.angle - 0.65, ev.angle + 0.65);
      ctx.strokeStyle = `rgba(255, 255, 255, ${0.65 * alpha})`;
      ctx.lineWidth = 2.2;
      ctx.lineCap = 'round';
      ctx.stroke();
      ctx.restore();
    } else if (ev.kind === 'SIPHON_BURST' && ev.tx !== undefined && ev.ty !== undefined) {
      ctx.save();
      ctx.setLineDash([7, 5]);
      ctx.beginPath();
      ctx.moveTo(ev.x, ev.y);
      ctx.lineTo(ev.tx, ev.ty);
      ctx.strokeStyle = hexToRgba(color, 0.9 * alpha);
      ctx.lineWidth = 3.2;
      ctx.stroke();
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

  ctx.save();
  // Annular crimson miasma outside safeZoneRadius
  ctx.beginPath();
  ctx.arc(0, 0, R, 0, Math.PI * 2, false);
  ctx.arc(0, 0, safeR, 0, Math.PI * 2, true);
  ctx.fillStyle = 'rgba(220, 38, 38, 0.22)';
  ctx.fill();

  // Sharp closing perimeter ring
  ctx.setLineDash([12, 8]);
  ctx.lineDashOffset = -snapshot.tick * 0.9;
  ctx.beginPath();
  ctx.arc(0, 0, safeR, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(248, 113, 113, 0.92)';
  ctx.lineWidth = 3;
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

    // Collision radius wireframe
    ctx.beginPath();
    ctx.arc(u.x, u.y, u.radius, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Target line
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

    // Unit ID label
    ctx.fillStyle = 'rgba(226, 232, 240, 0.75)';
    ctx.font = '10px "JetBrains Mono", monospace';
    ctx.fillText(`#${u.id}`, u.x + u.radius + 3, u.y - 3);
  }
  ctx.restore();
}
