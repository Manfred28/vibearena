import { ORGAN_SPECS, SIM_CONFIG, getSocketAngleRad } from "../config.ts";
import type {
  CreatureBlueprint,
  CreatureEntity,
  MountedOrganState,
  OrganId,
  SimSnapshot,
} from "../sim/types.ts";
import type { ParticlePool } from "./particles.ts";

export interface RenderOptions {
  width: number;
  height: number;
  timeSec: number;
  isTestDrive?: boolean;
  cameraZoom?: number;
  shakeAmp?: number;
}

/**
 * Stateless L2 Procedural Abyssal Canvas 2D Renderer.
 * Strictly reads `SimSnapshot` and renders; never mutates simulation state.
 */
export function renderArenaSnapshot(
  ctx: CanvasRenderingContext2D,
  snapshot: SimSnapshot,
  particles: ParticlePool,
  opts: RenderOptions
): void {
  const { width, height, timeSec, isTestDrive = false } = opts;

  // Deep abyssal slate-teal backdrop (#071018)
  ctx.save();
  ctx.fillStyle = "#071018";
  ctx.fillRect(0, 0, width, height);

  // Compute responsive camera scale so full circular arena fits comfortably with breathing margin
  const worldSpan = snapshot.arenaRadius * 2 + (isTestDrive ? 70 : 120);
  const scale = (Math.min(width, height) / worldSpan) * (opts.cameraZoom ?? 1);

  const shake = opts.shakeAmp ?? 0;
  const shakeX = shake > 0.2 ? Math.sin(timeSec * 85) * shake : 0;
  const shakeY = shake > 0.2 ? Math.cos(timeSec * 97) * shake : 0;

  ctx.translate(width * 0.5 + shakeX, height * 0.5 + shakeY);
  ctx.scale(scale, scale);

  // 1. Abyssal Basin & Caustic Depth Rings
  drawAbyssalStage(ctx, snapshot, timeSec, isTestDrive);

  // 2. Active Elastic Harpoon Tethers (underneath creature cores for clean layering)
  drawTethers(ctx, snapshot, timeSec);

  // 3. Creatures (Organs + Soft-Body Membrane + Core + Overhead Status Ring)
  for (let i = 0; i < snapshot.creatures.length; i++) {
    const c = snapshot.creatures[i];
    if (!c.alive) continue;
    drawCreature(ctx, c, timeSec, isTestDrive);
  }

  // 4. Projectiles (Acid Globs & Harpoon Lances)
  drawProjectiles(ctx, snapshot);

  // 5. Object-Pooled Particles (Shockwaves, Sparks, Plumes, Acid Sizzles)
  particles.render(ctx);

  ctx.restore();
}

function drawAbyssalStage(
  ctx: CanvasRenderingContext2D,
  snapshot: SimSnapshot,
  timeSec: number,
  isTestDrive: boolean
): void {
  const arenaR = snapshot.arenaRadius;
  const safeR = snapshot.safeRadius;

  // Outer corrosive zone glow (crimson-acid abyss outside safeRadius)
  if (!isTestDrive) {
    const outerGrad = ctx.createRadialGradient(0, 0, safeR * 0.85, 0, 0, arenaR + 140);
    outerGrad.addColorStop(0, "rgba(7, 16, 24, 0)");
    outerGrad.addColorStop(0.22, "rgba(190, 18, 60, 0.16)");
    outerGrad.addColorStop(0.65, "rgba(159, 18, 57, 0.34)");
    outerGrad.addColorStop(1, "rgba(76, 5, 25, 0.65)");
    ctx.fillStyle = outerGrad;
    ctx.beginPath();
    ctx.arc(0, 0, arenaR + 140, 0, Math.PI * 2);
    ctx.fill();
  }

  // Safe interior water basin radial depth gradient
  const basinGrad = ctx.createRadialGradient(0, 0, 20, 0, 0, safeR);
  basinGrad.addColorStop(0, "#0e2230");
  basinGrad.addColorStop(0.62, "#091824");
  basinGrad.addColorStop(1, "#07111a");
  ctx.fillStyle = basinGrad;
  ctx.beginPath();
  ctx.arc(0, 0, safeR, 0, Math.PI * 2);
  ctx.fill();

  // Subtle caustic concentric depth rings & abyssal grid lines
  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, safeR, 0, Math.PI * 2);
  ctx.clip();

  for (let i = 1; i <= 4; i++) {
    const ringR = (safeR * i) / 4.2 + Math.sin(timeSec * 0.9 + i) * 6;
    ctx.strokeStyle = `rgba(56, 189, 248, ${0.06 - i * 0.008})`;
    ctx.lineWidth = 1.4;
    ctx.setLineDash([14, 18]);
    ctx.lineDashOffset = (i % 2 === 0 ? 1 : -1) * timeSec * 14;
    ctx.beginPath();
    ctx.arc(0, 0, Math.max(12, ringR), 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // Subtle crosshairs for spatial speed & drift readability
  ctx.strokeStyle = "rgba(148, 163, 184, 0.07)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(-arenaR, 0);
  ctx.lineTo(arenaR, 0);
  ctx.moveTo(0, -arenaR);
  ctx.lineTo(0, arenaR);
  ctx.stroke();

  // Ambient floating deep-sea benthic motes (deterministic positions)
  for (let m = 0; m < 28; m++) {
    const baseAngle = m * 2.39996 + timeSec * (0.025 + (m % 3) * 0.012);
    const dist = ((m * 97) % Math.max(40, Math.floor(safeR - 20))) + 18;
    const mx = Math.cos(baseAngle) * dist;
    const my = Math.sin(baseAngle) * dist;
    const pulse = 0.14 + 0.1 * Math.sin(timeSec * 2 + m);
    ctx.fillStyle = `rgba(125, 211, 252, ${pulse.toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(mx, my, 1.8 + (m % 3) * 0.8, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // Pulsing Corrosive Rim Boundary
  const pulse = 0.5 + 0.5 * Math.sin(timeSec * 5.2);
  if (isTestDrive) {
    ctx.strokeStyle = "rgba(56, 189, 248, 0.35)";
    ctx.lineWidth = 2.5;
    ctx.setLineDash([8, 8]);
    ctx.beginPath();
    ctx.arc(0, 0, safeR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  } else {
    // Soft outer crimson aura ring
    ctx.strokeStyle = `rgba(244, 63, 94, ${(0.22 + pulse * 0.18).toFixed(3)})`;
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.arc(0, 0, safeR + 4, 0, Math.PI * 2);
    ctx.stroke();

    // Crisp boiling acid rim line
    ctx.strokeStyle = `rgba(251, 113, 133, ${(0.72 + pulse * 0.25).toFixed(3)})`;
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.arc(0, 0, safeR, 0, Math.PI * 2);
    ctx.stroke();

    // Subtle dashed outer original arena ring when shrinking
    if (safeR < SIM_CONFIG.safeRadiusStart - 4) {
      ctx.strokeStyle = "rgba(244, 63, 94, 0.2)";
      ctx.lineWidth = 1.5;
      ctx.setLineDash([10, 14]);
      ctx.beginPath();
      ctx.arc(0, 0, SIM_CONFIG.safeRadiusStart, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }
}

function drawTethers(
  ctx: CanvasRenderingContext2D,
  snapshot: SimSnapshot,
  timeSec: number
): void {
  for (let i = 0; i < snapshot.tethers.length; i++) {
    const t = snapshot.tethers[i];
    const src = snapshot.creatures.find((c) => c.id === t.sourceCreatureId);
    const tgt = snapshot.creatures.find((c) => c.id === t.targetCreatureId);
    if (!src || !tgt || !src.alive || !tgt.alive) continue;

    const org = src.organs.find((o) => o.mount.socket === t.sourceSocket);
    const ax = org ? org.worldX : src.x;
    const ay = org ? org.worldY : src.y;
    const bx = tgt.x;
    const by = tgt.y;

    const dist = Math.hypot(bx - ax, by - ay);
    const tension = Math.max(0, Math.min(1, (dist - t.restLength) / 220));

    // Interpolate glow from teal (#2dd4bf) to taut warning amber (#f59e0b)
    const strokeColor = tension > 0.55 ? "#fbbf24" : "#2dd4bf";

    ctx.save();
    ctx.strokeStyle = strokeColor;
    ctx.globalAlpha = 0.28;
    ctx.lineWidth = 9;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    ctx.stroke();

    // Vibrating bio-filament core line
    ctx.globalAlpha = 0.95;
    ctx.lineWidth = 2.6 + tension * 1.4;
    ctx.beginPath();
    const segments = 14;
    const perpX = dist > 1 ? -(by - ay) / dist : 0;
    const perpY = dist > 1 ? (bx - ax) / dist : 1;
    const amp = (1 - tension * 0.65) * 5.5;
    for (let s = 0; s <= segments; s++) {
      const frac = s / segments;
      const wave =
        Math.sin(frac * Math.PI) *
        Math.sin(frac * 18 - timeSec * 24) *
        amp;
      const px = ax + (bx - ax) * frac + perpX * wave;
      const py = ay + (by - ay) * frac + perpY * wave;
      if (s === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();

    // Anchor barb dot on target
    ctx.fillStyle = strokeColor;
    ctx.beginPath();
    ctx.arc(bx, by, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

function drawCreature(
  ctx: CanvasRenderingContext2D,
  creature: CreatureEntity,
  timeSec: number,
  isTestDrive: boolean
): void {
  ctx.save();

  // 1. Draw organs first (connected naturally to membrane perimeter)
  for (let i = 0; i < creature.organs.length; i++) {
    const org = creature.organs[i];
    drawMountedOrgan(ctx, creature, org, timeSec);
  }

  // 2. Soft-body wobbling cell membrane around core
  const r = creature.coreRadius;
  const lobes = 28;
  ctx.save();
  ctx.translate(creature.x, creature.y);
  ctx.rotate(creature.angle);

  // Subtle ambient bioluminescent aura
  const auraGrad = ctx.createRadialGradient(0, 0, r * 0.4, 0, 0, r * 1.65);
  auraGrad.addColorStop(0, hexToRgba(creature.color, 0.24));
  auraGrad.addColorStop(1, hexToRgba(creature.color, 0));
  ctx.fillStyle = auraGrad;
  ctx.beginPath();
  ctx.arc(0, 0, r * 1.65, 0, Math.PI * 2);
  ctx.fill();

  // Harmonic wobbling cytoplasm silhouette
  ctx.beginPath();
  for (let i = 0; i <= lobes; i++) {
    const theta = (i / lobes) * Math.PI * 2;
    const w1 = Math.sin(theta * 3 + creature.wobblePhase) * creature.wobbleAmp;
    const w2 = Math.cos(theta * 5 - creature.wobblePhase * 1.3) * creature.wobbleAmp * 0.5;
    const rad = r * (1 + w1 + w2);
    const px = Math.cos(theta) * rad;
    const py = Math.sin(theta) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();

  const bodyGrad = ctx.createRadialGradient(-r * 0.25, -r * 0.25, 4, 0, 0, r * 1.15);
  if (creature.hitFlashTicks > 0) {
    bodyGrad.addColorStop(0, "#ffffff");
    bodyGrad.addColorStop(0.65, creature.color);
    bodyGrad.addColorStop(1, "#0f172a");
  } else {
    bodyGrad.addColorStop(0, hexToRgba(creature.color, 0.62));
    bodyGrad.addColorStop(0.55, hexToRgba(creature.color, 0.26));
    bodyGrad.addColorStop(1, "#0c1b29");
  }
  ctx.fillStyle = bodyGrad;
  ctx.fill();

  ctx.strokeStyle =
    creature.hitFlashTicks > 0
      ? "#ffffff"
      : creature.inCorrosiveRim
      ? "#fb7185"
      : creature.color;
  ctx.lineWidth = creature.isPlayer ? 2.8 : 2.2;
  ctx.stroke();

  // Inner pulsing nucleus
  const nucPulse = 1 + Math.sin(timeSec * 4.5 + creature.id) * 0.08;
  ctx.fillStyle = hexToRgba(creature.color, 0.45);
  ctx.beginPath();
  ctx.arc(-4, 0, r * 0.36 * nucPulse, 0, Math.PI * 2);
  ctx.fill();

  // Directional twin abyssal eyes (+X forward) so players ALWAYS read heading at a glance
  const eyeX = r * 0.42;
  const eyeY = r * 0.28;
  for (const sign of [-1, 1]) {
    ctx.fillStyle = "#040a10";
    ctx.beginPath();
    ctx.arc(eyeX, sign * eyeY, 5.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#f8fafc";
    ctx.beginPath();
    ctx.arc(eyeX + 1.4, sign * eyeY, 2.3, 0, Math.PI * 2);
    ctx.fill();
  }

  // Forward heading chevron for player readability
  if (creature.isPlayer) {
    ctx.strokeStyle = "rgba(255,255,255,0.65)";
    ctx.lineWidth = 1.8;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(r * 0.72, -4);
    ctx.lineTo(r * 0.88, 0);
    ctx.lineTo(r * 0.72, 4);
    ctx.stroke();
  }

  ctx.restore();

  // 3. Compact overhead HP bar (in Arena combat, not Test-Drive)
  if (!isTestDrive) {
    const hpFrac = Math.max(0, Math.min(1, creature.hp / creature.maxHp));
    const barW = 54;
    const barH = 5;
    const bx = creature.x - barW * 0.5;
    const by = creature.y - creature.coreRadius - 26;

    ctx.fillStyle = "rgba(4, 10, 16, 0.82)";
    ctx.fillRect(bx - 1, by - 1, barW + 2, barH + 2);

    ctx.fillStyle = creature.isPlayer
      ? hpFrac > 0.35
        ? "#38bdf8"
        : "#fb7185"
      : hpFrac > 0.35
      ? "#f59e0b"
      : "#ef4444";
    ctx.fillRect(bx, by, barW * hpFrac, barH);
  }

  ctx.restore();
}

function drawMountedOrgan(
  ctx: CanvasRenderingContext2D,
  creature: CreatureEntity,
  organ: MountedOrganState,
  timeSec: number
): void {
  const spec = ORGAN_SPECS[organ.mount.organId];
  const isFlashing = organ.flashTicks > 0;
  const isDisabled = organ.disabledTicks > 0;

  ctx.save();
  ctx.translate(organ.worldX, organ.worldY);
  ctx.rotate(organ.worldAngle);

  // Disabled Volatile Blister renders as regenerating translucent bud with radial progress ring
  if (isDisabled) {
    const regrowTotal = spec.blisterRegrowTicks ?? 360;
    const progress = 1 - organ.disabledTicks / regrowTotal;
    ctx.fillStyle = "rgba(239, 68, 68, 0.15)";
    ctx.beginPath();
    ctx.arc(0, 0, organ.radius * (0.45 + progress * 0.45), 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = "rgba(248, 113, 113, 0.7)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, organ.radius * 0.8, -Math.PI / 2, -Math.PI / 2 + progress * Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    return;
  }

  const r = organ.radius;

  switch (organ.mount.organId) {
    case "JET_FLAGELLA": {
      const thrustActive = Math.abs(creature.lastThrottle) > 0.08 || creature.lastBoost || isFlashing;
      const freq = thrustActive ? 22 : 9;
      const amp = thrustActive ? 6.5 : 3.2;

      // Dual animated waving flagella ribbons extending along +X (outward nozzle direction)
      ctx.strokeStyle = isFlashing ? "#ffffff" : thrustActive ? "#7dd3fc" : "#38bdf8";
      ctx.lineWidth = thrustActive ? 2.8 : 2.1;
      ctx.lineCap = "round";
      for (const offsetY of [-4.2, 4.2]) {
        ctx.beginPath();
        ctx.moveTo(2, offsetY);
        for (let s = 1; s <= 6; s++) {
          const sx = 2 + s * 4.4;
          const sy =
            offsetY +
            Math.sin(timeSec * freq - s * 0.9 + organ.mount.socket) * amp * (s / 6);
          ctx.lineTo(sx, sy);
        }
        ctx.stroke();
      }

      // Propulsion nozzle bell
      ctx.fillStyle = isFlashing ? "#e0f2fe" : "#0c4a6e";
      ctx.strokeStyle = "#38bdf8";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-7, -7);
      ctx.lineTo(7, -10);
      ctx.lineTo(7, 10);
      ctx.lineTo(-7, 7);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      break;
    }

    case "BONE_SPIKE": {
      // Socket collar
      ctx.fillStyle = "#334155";
      ctx.beginPath();
      ctx.arc(-3, 0, r * 0.65, 0, Math.PI * 2);
      ctx.fill();

      // Calcified tapered lance pointing along +X
      ctx.fillStyle = isFlashing ? "#fef08a" : "#f1f5f9";
      ctx.strokeStyle = "#94a3b8";
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(-6, -8);
      ctx.lineTo(7, -5.5);
      ctx.lineTo(22, 0);
      ctx.lineTo(7, 5.5);
      ctx.lineTo(-6, 8);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Specular center ridge
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(-2, 0);
      ctx.lineTo(18, 0);
      ctx.stroke();
      break;
    }

    case "BUMPER_SAC": {
      const squash = isFlashing ? 1.18 : 1 + Math.sin(timeSec * 6 + organ.mount.socket) * 0.05;
      const ready = organ.cooldownTicks === 0;
      const grad = ctx.createRadialGradient(2, -2, 2, 0, 0, r * squash);
      grad.addColorStop(0, isFlashing ? "#ffffff" : "#fde68a");
      grad.addColorStop(0.65, "#f59e0b");
      grad.addColorStop(1, "#92400e");

      ctx.fillStyle = grad;
      ctx.strokeStyle = ready ? "#fcd34d" : "#78350f";
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(2, 0, r * squash, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Internal elastic pressure ring
      ctx.strokeStyle = "rgba(255,255,255,0.5)";
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.arc(3, 0, r * 0.52, -1.1, 1.1);
      ctx.stroke();
      break;
    }

    case "HARPOON_TENDRIL": {
      const ready = organ.cooldownTicks === 0;
      // Bio-winch housing
      ctx.fillStyle = "#134e4a";
      ctx.strokeStyle = "#2dd4bf";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(-2, 0, r * 0.78, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Barbed spearhead (bright when loaded)
      ctx.fillStyle = isFlashing ? "#ffffff" : ready ? "#5eead4" : "#0f766e";
      ctx.beginPath();
      ctx.moveTo(2, -3);
      ctx.lineTo(12, -3);
      ctx.lineTo(10, -7);
      ctx.lineTo(20, 0);
      ctx.lineTo(10, 7);
      ctx.lineTo(12, 3);
      ctx.lineTo(2, 3);
      ctx.closePath();
      ctx.fill();
      break;
    }

    case "RECOIL_SPITTER": {
      const recoilOffset = isFlashing ? -4 : 0;
      ctx.translate(recoilOffset, 0);

      // Acid gland barrel
      ctx.fillStyle = "#365314";
      ctx.strokeStyle = "#a3e635";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(-8, -8, 19, 16, 6);
      ctx.fill();
      ctx.stroke();

      // Glowing lime throat sac
      ctx.fillStyle = isFlashing ? "#ffffff" : "#bef264";
      ctx.beginPath();
      ctx.arc(9, 0, 4.8, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case "GRINDER_MAW": {
      const chomp = Math.abs(Math.sin(timeSec * (isFlashing ? 34 : 14) + organ.mount.socket)) * 0.34;
      // Jaw base
      ctx.fillStyle = "#881337";
      ctx.strokeStyle = "#fb7185";
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(-2, 0, r * 0.72, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Counter-oscillating upper & lower serrated pincers
      for (const sign of [-1, 1]) {
        ctx.save();
        ctx.rotate(sign * (0.18 + chomp));
        ctx.fillStyle = isFlashing ? "#fecdd3" : "#fb7185";
        ctx.beginPath();
        ctx.moveTo(0, sign * 2);
        ctx.lineTo(15, sign * 9);
        ctx.lineTo(19, sign * 1.5);
        ctx.lineTo(11, sign * 2);
        ctx.lineTo(8, sign * 4.5);
        ctx.lineTo(4, sign * 1.5);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      break;
    }

    case "VOLATILE_BLISTER": {
      const pulse = 1 + Math.sin(timeSec * 9 + organ.mount.socket) * 0.1;
      const grad = ctx.createRadialGradient(2, 0, 2, 1, 0, r * pulse);
      grad.addColorStop(0, "#fef08a");
      grad.addColorStop(0.45, "#ef4444");
      grad.addColorStop(1, "#7f1d1d");

      ctx.fillStyle = grad;
      ctx.strokeStyle = "#fca5a5";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(1, 0, r * pulse, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Unstable plasma veins
      ctx.strokeStyle = "rgba(254, 240, 138, 0.75)";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(-4, -4);
      ctx.lineTo(2, 0);
      ctx.lineTo(7, -3);
      ctx.moveTo(2, 0);
      ctx.lineTo(5, 6);
      ctx.stroke();
      break;
    }

    case "CHITIN_PLATE": {
      // Heavy curved carapace shield spanning outer arc
      ctx.fillStyle = isFlashing ? "#f8fafc" : "#475569";
      ctx.strokeStyle = isFlashing ? "#ffffff" : "#cbd5e1";
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(-8, 0, r + 10, -0.78, 0.78);
      ctx.arc(-11, 0, r + 2, 0.72, -0.72, true);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Rivet ridge highlight
      ctx.strokeStyle = "rgba(226, 232, 240, 0.55)";
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.arc(-8, 0, r + 6, -0.5, 0.5);
      ctx.stroke();
      break;
    }
  }

  ctx.restore();
}

function drawProjectiles(ctx: CanvasRenderingContext2D, snapshot: SimSnapshot): void {
  for (let i = 0; i < snapshot.projectiles.length; i++) {
    const p = snapshot.projectiles[i];
    const angle = Math.atan2(p.vy, p.vx);

    if (p.kind === "HARPOON") {
      // Trailing bio-line back toward owner while in flight
      const owner = snapshot.creatures.find((c) => c.id === p.ownerCreatureId);
      if (owner && owner.alive) {
        const org = owner.organs.find((o) => o.mount.socket === p.sourceSocket);
        const ox = org ? org.worldX : owner.x;
        const oy = org ? org.worldY : owner.y;
        ctx.save();
        ctx.strokeStyle = "rgba(45, 212, 191, 0.65)";
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.moveTo(ox, oy);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();
        ctx.restore();
      }

      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(angle);
      ctx.fillStyle = "#5eead4";
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(12, 0);
      ctx.lineTo(-4, -6);
      ctx.lineTo(-1, 0);
      ctx.lineTo(-4, 6);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    } else {
      // Acid glob stretched along velocity vector
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(angle);
      const grad = ctx.createRadialGradient(2, 0, 1, 0, 0, p.radius * 1.4);
      grad.addColorStop(0, "#ecfccb");
      grad.addColorStop(0.55, "#a3e635");
      grad.addColorStop(1, "rgba(101, 163, 13, 0)");

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(0, 0, p.radius * 1.45, p.radius * 0.95, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }
}

/**
 * Renders a standalone animated silhouette of any CreatureBlueprint (used for Opponent Scouting in the Lab).
 */
export function renderBlueprintPreviewCanvas(
  ctx: CanvasRenderingContext2D,
  blueprint: CreatureBlueprint,
  width: number,
  height: number,
  timeSec: number
): void {
  ctx.save();
  ctx.clearRect(0, 0, width, height);

  const fakeOrgans: MountedOrganState[] = blueprint.organs.map((mount) => {
    const spec = ORGAN_SPECS[mount.organId];
    const sa = getSocketAngleRad(mount.socket);
    const lx = Math.cos(sa) * spec.socketDistance;
    const ly = Math.sin(sa) * spec.socketDistance;
    return {
      mount,
      localX: lx,
      localY: ly,
      worldX: lx,
      worldY: ly,
      worldAngle: sa + mount.mountAngleOffsetRad,
      radius: spec.radius,
      mass: spec.mass,
      restitution: spec.restitution,
      cooldownTicks: 0,
      disabledTicks: 0,
      flashTicks: 0,
    };
  });

  const dummy: CreatureEntity = {
    id: 0,
    blueprintId: blueprint.id,
    name: blueprint.name,
    color: blueprint.color,
    isPlayer: false,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    angle: 0,
    angularVelocity: 0,
    forceX: 0,
    forceY: 0,
    torque: 0,
    coreRadius: SIM_CONFIG.coreRadius,
    totalMass: SIM_CONFIG.coreMass,
    invMass: 1 / SIM_CONFIG.coreMass,
    momentOfInertia: 1000,
    invInertia: 1 / 1000,
    hp: SIM_CONFIG.coreMaxHp,
    maxHp: SIM_CONFIG.coreMaxHp,
    organs: fakeOrgans,
    hitFlashTicks: 0,
    wobblePhase: timeSec * 3,
    wobbleAmp: 0.045,
    alive: true,
    inCorrosiveRim: false,
    lastThrottle: 0.5,
    lastBoost: false,
  };

  const scale = Math.min(width, height) / 140;
  ctx.translate(width * 0.5, height * 0.5);
  ctx.scale(scale, scale);
  ctx.rotate(Math.sin(timeSec * 0.85) * 0.22);

  drawCreature(ctx, dummy, timeSec, true);
  ctx.restore();
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace("#", "");
  if (clean.length !== 6) return `rgba(56, 189, 248, ${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function getOrganDisplayColor(organId: OrganId): string {
  return ORGAN_SPECS[organId].accentColor;
}
