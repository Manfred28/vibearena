import { ORGAN_SPECS, SIM_CONFIG, SYNERGY_SPECS, getSocketAngleRad } from "../config.ts";
import type {
  ArenaToyEntity,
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
  showCallouts?: boolean;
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
  const {
    width,
    height,
    timeSec,
    isTestDrive = false,
    showCallouts = true,
  } = opts;

  ctx.save();
  ctx.fillStyle = "#071018";
  ctx.fillRect(0, 0, width, height);

  const worldSpan = snapshot.arenaRadius * 2 + (isTestDrive ? 70 : 120);
  const scale = (Math.min(width, height) / worldSpan) * (opts.cameraZoom ?? 1);

  const shake = opts.shakeAmp ?? 0;
  const shakeX = shake > 0.25 ? Math.sin(timeSec * 92) * shake : 0;
  const shakeY = shake > 0.25 ? Math.cos(timeSec * 107) * shake : 0;

  ctx.translate(width * 0.5 + shakeX, height * 0.5 + shakeY);
  ctx.scale(scale, scale);

  // 1. Abyssal Basin & Caustic Depth Rings
  drawAbyssalStage(ctx, snapshot, timeSec, isTestDrive);

  // 2. Physical Arena Toys (Bouncy Coral Pillars & Drifting Spore Mines)
  drawArenaToys(ctx, snapshot.arenaToys, timeSec);

  // 3. Active Elastic Harpoon Tethers (Creatures & Spore Mines!)
  drawTethers(ctx, snapshot, timeSec);

  // 4. Creatures (Synergy Links + Organs + Soft-Body Membrane + Core + Status)
  for (let i = 0; i < snapshot.creatures.length; i++) {
    const c = snapshot.creatures[i];
    if (!c.alive) continue;
    drawCreature(ctx, c, timeSec, isTestDrive);
  }

  // 5. Projectiles (Acid Globs, Bomb Globs, Siege Slugs, & Harpoon Lances)
  drawProjectiles(ctx, snapshot, timeSec);

  // 6. Object-Pooled Particles & Floating Combat Callouts
  particles.render(ctx, showCallouts);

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

  if (!isTestDrive) {
    const outerGrad = ctx.createRadialGradient(0, 0, safeR * 0.85, 0, 0, arenaR + 140);
    outerGrad.addColorStop(0, "rgba(7, 16, 24, 0)");
    outerGrad.addColorStop(0.22, "rgba(190, 18, 60, 0.18)");
    outerGrad.addColorStop(0.65, "rgba(159, 18, 57, 0.36)");
    outerGrad.addColorStop(1, "rgba(76, 5, 25, 0.68)");
    ctx.fillStyle = outerGrad;
    ctx.beginPath();
    ctx.arc(0, 0, arenaR + 140, 0, Math.PI * 2);
    ctx.fill();
  }

  const basinGrad = ctx.createRadialGradient(0, 0, 20, 0, 0, safeR);
  basinGrad.addColorStop(0, "#0e2230");
  basinGrad.addColorStop(0.62, "#091824");
  basinGrad.addColorStop(1, "#07111a");
  ctx.fillStyle = basinGrad;
  ctx.beginPath();
  ctx.arc(0, 0, safeR, 0, Math.PI * 2);
  ctx.fill();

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

  ctx.strokeStyle = "rgba(148, 163, 184, 0.07)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(-arenaR, 0);
  ctx.lineTo(arenaR, 0);
  ctx.moveTo(0, -arenaR);
  ctx.lineTo(0, arenaR);
  ctx.stroke();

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
    ctx.strokeStyle = `rgba(244, 63, 94, ${(0.24 + pulse * 0.2).toFixed(3)})`;
    ctx.lineWidth = 15;
    ctx.beginPath();
    ctx.arc(0, 0, safeR + 4, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = `rgba(251, 113, 133, ${(0.75 + pulse * 0.25).toFixed(3)})`;
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.arc(0, 0, safeR, 0, Math.PI * 2);
    ctx.stroke();

    if (safeR < SIM_CONFIG.safeRadiusStart - 4) {
      ctx.strokeStyle = "rgba(244, 63, 94, 0.22)";
      ctx.lineWidth = 1.5;
      ctx.setLineDash([10, 14]);
      ctx.beginPath();
      ctx.arc(0, 0, SIM_CONFIG.safeRadiusStart, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }
}

function drawArenaToys(
  ctx: CanvasRenderingContext2D,
  toys: readonly ArenaToyEntity[],
  timeSec: number
): void {
  for (let i = 0; i < toys.length; i++) {
    const toy = toys[i];
    ctx.save();
    ctx.translate(toy.x, toy.y);

    if (toy.kind === "CORAL_PILLAR") {
      // Static high-restitution Bouncy Coral Pillar (e = 1.25)
      const flash = toy.flashTicks > 0;
      const scale = flash ? 1.12 : 1 + Math.sin(timeSec * 3.5 + toy.pulsePhase) * 0.03;
      const r = toy.radius * scale;

      // Ambient magenta bumper aura
      const aura = ctx.createRadialGradient(0, 0, r * 0.5, 0, 0, r * 1.65);
      aura.addColorStop(0, "rgba(244, 114, 182, 0.28)");
      aura.addColorStop(1, "rgba(244, 114, 182, 0)");
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.65, 0, Math.PI * 2);
      ctx.fill();

      // Coral scalloped perimeter petals
      ctx.beginPath();
      const petals = 10;
      for (let p = 0; p <= petals * 4; p++) {
        const theta = (p / (petals * 4)) * Math.PI * 2;
        const rad = r * (0.94 + Math.sin(theta * petals) * 0.09);
        const px = Math.cos(theta) * rad;
        const py = Math.sin(theta) * rad;
        if (p === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();

      const grad = ctx.createRadialGradient(-4, -4, 3, 0, 0, r);
      grad.addColorStop(0, flash ? "#ffffff" : "#fbcfe8");
      grad.addColorStop(0.55, "#ec4899");
      grad.addColorStop(1, "#831843");
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.strokeStyle = flash ? "#ffffff" : "#f9a8d4";
      ctx.lineWidth = 2.6;
      ctx.stroke();

      // Inner pinball ring
      ctx.strokeStyle = "rgba(255,255,255,0.55)";
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.52, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      // Drifting Explosive Spore Mine
      if (toy.disabledTicks > 0) {
        // Subtle regenerating ghost indicator
        const progress = 1 - toy.disabledTicks / SIM_CONFIG.sporeMineRespawnTicks;
        ctx.strokeStyle = "rgba(251, 146, 60, 0.35)";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, toy.radius * 0.7, -Math.PI / 2, -Math.PI / 2 + progress * Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.rotate(toy.angle + timeSec * 0.5);
        const pulse = 1 + Math.sin(timeSec * 8 + toy.pulsePhase) * 0.08;
        const r = toy.radius * pulse;

        // Hazard glow
        const glow = ctx.createRadialGradient(0, 0, 3, 0, 0, r * 1.75);
        glow.addColorStop(0, "rgba(251, 146, 60, 0.35)");
        glow.addColorStop(1, "rgba(251, 146, 60, 0)");
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(0, 0, r * 1.75, 0, Math.PI * 2);
        ctx.fill();

        // 8 radial mine trigger studs
        ctx.strokeStyle = "#fdba74";
        ctx.lineWidth = 2.6;
        for (let s = 0; s < 8; s++) {
          const a = (s / 8) * Math.PI * 2;
          ctx.beginPath();
          ctx.moveTo(Math.cos(a) * (r * 0.7), Math.sin(a) * (r * 0.7));
          ctx.lineTo(Math.cos(a) * (r * 1.24), Math.sin(a) * (r * 1.24));
          ctx.stroke();
        }

        const mineGrad = ctx.createRadialGradient(-2, -2, 2, 0, 0, r);
        mineGrad.addColorStop(0, "#fef08a");
        mineGrad.addColorStop(0.5, "#f97316");
        mineGrad.addColorStop(1, "#7c2d12");
        ctx.fillStyle = mineGrad;
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "#fed7aa";
        ctx.lineWidth = 1.8;
        ctx.stroke();
      }
    }

    ctx.restore();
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
    if (!src || !src.alive) continue;

    let bx = 0;
    let by = 0;
    if (t.targetToyId && t.targetToyId > 0) {
      const toy = snapshot.arenaToys.find((at) => at.id === t.targetToyId);
      if (!toy || toy.disabledTicks > 0) continue;
      bx = toy.x;
      by = toy.y;
    } else {
      const tgt = snapshot.creatures.find((c) => c.id === t.targetCreatureId);
      if (!tgt || !tgt.alive) continue;
      bx = tgt.x;
      by = tgt.y;
    }

    const org = src.organs.find((o) => o.mount.socket === t.sourceSocket);
    const ax = org ? org.worldX : src.x;
    const ay = org ? org.worldY : src.y;

    const dist = Math.hypot(bx - ax, by - ay);
    const tension = Math.max(0, Math.min(1, (dist - t.restLength) / 220));
    const strokeColor = tension > 0.55 ? "#fbbf24" : "#2dd4bf";

    ctx.save();
    ctx.strokeStyle = strokeColor;
    ctx.globalAlpha = 0.3;
    ctx.lineWidth = 10;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    ctx.stroke();

    ctx.globalAlpha = 0.96;
    ctx.lineWidth = 2.8 + tension * 1.6;
    ctx.beginPath();
    const segments = 14;
    const perpX = dist > 1 ? -(by - ay) / dist : 0;
    const perpY = dist > 1 ? (bx - ax) / dist : 1;
    const amp = (1 - tension * 0.65) * 5.5;
    for (let s = 0; s <= segments; s++) {
      const frac = s / segments;
      const wave =
        Math.sin(frac * Math.PI) * Math.sin(frac * 18 - timeSec * 24) * amp;
      const px = ax + (bx - ax) * frac + perpX * wave;
      const py = ay + (by - ay) * frac + perpY * wave;
      if (s === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();

    ctx.fillStyle = strokeColor;
    ctx.beginPath();
    ctx.arc(bx, by, 5.5, 0, Math.PI * 2);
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

  // 0. Gravity Stomach active swirl aura while boosting
  if (creature.lastBoost && creature.mutations.includes("GRAVITY_STOMACH")) {
    ctx.save();
    ctx.translate(creature.x, creature.y);
    ctx.rotate(-timeSec * 4.5);
    ctx.strokeStyle = "rgba(192, 132, 252, 0.42)";
    ctx.lineWidth = 2.2;
    ctx.setLineDash([14, 18]);
    ctx.beginPath();
    ctx.arc(0, 0, SIM_CONFIG.mutationGravityRadius * 0.6, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  // 1. Live Glowing Adjacency Synergy Links between neighboring organs
  for (let i = 0; i < creature.activeSynergies.length; i++) {
    const syn = creature.activeSynergies[i];
    const orgA = creature.organs.find((o) => o.mount.socket === syn.socketA);
    const orgB = creature.organs.find((o) => o.mount.socket === syn.socketB);
    if (!orgA || !orgB || orgA.disabledTicks > 0 || orgB.disabledTicks > 0) continue;
    const spec = SYNERGY_SPECS[syn.id];
    ctx.save();
    ctx.strokeStyle = spec.color;
    ctx.globalAlpha = 0.55 + Math.sin(timeSec * 7 + i) * 0.2;
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(orgA.worldX, orgA.worldY);
    ctx.lineTo(orgB.worldX, orgB.worldY);
    ctx.stroke();
    ctx.restore();
  }

  // 2. Mounted Organs
  for (let i = 0; i < creature.organs.length; i++) {
    drawMountedOrgan(ctx, creature, creature.organs[i], timeSec);
  }

  // 3. Soft-body wobbling cell membrane around core
  const r = creature.coreRadius;
  const lobes = 28;
  ctx.save();
  ctx.translate(creature.x, creature.y);
  ctx.rotate(creature.angle);

  // Distinct High-Contrast Player Aura vs Bot Aura
  const auraRadius = creature.isPlayer ? r * 1.9 : r * 1.55;
  const auraGrad = ctx.createRadialGradient(0, 0, r * 0.4, 0, 0, auraRadius);
  auraGrad.addColorStop(0, hexToRgba(creature.color, creature.isPlayer ? 0.34 : 0.22));
  auraGrad.addColorStop(1, hexToRgba(creature.color, 0));
  ctx.fillStyle = auraGrad;
  ctx.beginPath();
  ctx.arc(0, 0, auraRadius, 0, Math.PI * 2);
  ctx.fill();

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
    bodyGrad.addColorStop(0, hexToRgba(creature.color, 0.68));
    bodyGrad.addColorStop(0.55, hexToRgba(creature.color, 0.28));
    bodyGrad.addColorStop(1, "#0c1b29");
  }
  ctx.fillStyle = bodyGrad;
  ctx.fill();

  if (creature.isClone) {
    ctx.setLineDash([5, 4]);
  }
  ctx.strokeStyle =
    creature.hitFlashTicks > 0
      ? "#ffffff"
      : creature.inCorrosiveRim
      ? "#fb7185"
      : creature.color;
  ctx.lineWidth = creature.isPlayer ? 3.4 : 2.3;
  ctx.stroke();
  ctx.setLineDash([]);

  // Crisp inner white identity ring exclusively for Player creature!
  if (creature.isPlayer) {
    ctx.strokeStyle = "rgba(255, 255, 255, 0.78)";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.78, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Inner pulsing nucleus
  const nucPulse = 1 + Math.sin(timeSec * 4.5 + creature.id) * 0.08;
  ctx.fillStyle = hexToRgba(creature.color, 0.45);
  ctx.beginPath();
  ctx.arc(-4, 0, r * 0.34 * nucPulse, 0, Math.PI * 2);
  ctx.fill();

  // Directional twin eyes (+X forward)
  const eyeX = r * 0.42;
  const eyeY = r * 0.28;
  for (const sign of [-1, 1]) {
    ctx.fillStyle = "#040a10";
    ctx.beginPath();
    ctx.arc(eyeX, sign * eyeY, creature.isClone ? 3.4 : 5.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#f8fafc";
    ctx.beginPath();
    ctx.arc(eyeX + 1.3, sign * eyeY, creature.isClone ? 1.5 : 2.3, 0, Math.PI * 2);
    ctx.fill();
  }

  // Bright forward heading chevron + subtle aim sightline for Player
  if (creature.isPlayer) {
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 2.2;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(r * 0.7, -5);
    ctx.lineTo(r * 0.92, 0);
    ctx.lineTo(r * 0.7, 5);
    ctx.stroke();

    if (Math.abs(creature.angularVelocity) < 5.5) {
      ctx.save();
      ctx.strokeStyle = "rgba(103, 232, 249, 0.32)";
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 6]);
      ctx.beginPath();
      ctx.moveTo(r + 16, 0);
      ctx.lineTo(r + 125, 0);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }
  }

  ctx.restore();

  // 4. Compact overhead HP bar matched to creature's exact palette
  if (!isTestDrive && !creature.isClone) {
    const hpFrac = Math.max(0, Math.min(1, creature.hp / creature.maxHp));
    const barW = 56;
    const barH = 5.5;
    const bx = creature.x - barW * 0.5;
    const by = creature.y - creature.coreRadius - 27;

    ctx.fillStyle = "rgba(4, 10, 16, 0.85)";
    ctx.fillRect(bx - 1, by - 1, barW + 2, barH + 2);

    ctx.fillStyle = creature.inCorrosiveRim ? "#f43f5e" : creature.color;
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

  if (isDisabled) {
    const regrowTotal = spec.blisterRegrowTicks ?? 360;
    const progress = 1 - organ.disabledTicks / regrowTotal;
    ctx.fillStyle = "rgba(239, 68, 68, 0.16)";
    ctx.beginPath();
    ctx.arc(0, 0, organ.radius * (0.45 + progress * 0.45), 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = "rgba(248, 113, 113, 0.75)";
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(0, 0, organ.radius * 0.8, -Math.PI / 2, -Math.PI / 2 + progress * Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    return;
  }

  const r = organ.radius;

  switch (organ.mount.organId) {
    case "JET_FLAGELLA": {
      const thrustActive =
        Math.abs(creature.lastThrottle) > 0.08 || creature.lastBoost || isFlashing;
      const freq = thrustActive ? 24 : 9;
      const amp = thrustActive ? 7.2 : 3.2;

      ctx.strokeStyle = isFlashing ? "#ffffff" : thrustActive ? "#7dd3fc" : "#38bdf8";
      ctx.lineWidth = thrustActive ? 3.0 : 2.1;
      ctx.lineCap = "round";
      for (const offsetY of [-4.2, 4.2]) {
        ctx.beginPath();
        ctx.moveTo(2, offsetY);
        for (let s = 1; s <= 6; s++) {
          const sx = 2 + s * 4.5;
          const sy =
            offsetY +
            Math.sin(timeSec * freq - s * 0.9 + organ.mount.socket) * amp * (s / 6);
          ctx.lineTo(sx, sy);
        }
        ctx.stroke();
      }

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
      // Superheated Lance plasma halo!
      if (organ.superheated) {
        const glow = ctx.createRadialGradient(10, 0, 2, 10, 0, 24);
        glow.addColorStop(0, "rgba(125, 211, 252, 0.85)");
        glow.addColorStop(1, "rgba(56, 189, 248, 0)");
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(10, 0, 24, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.fillStyle = "#334155";
      ctx.beginPath();
      ctx.arc(-3, 0, r * 0.65, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = organ.superheated
        ? "#e0f2fe"
        : isFlashing
        ? "#fef08a"
        : "#f1f5f9";
      ctx.strokeStyle = organ.superheated ? "#38bdf8" : "#94a3b8";
      ctx.lineWidth = organ.superheated ? 2.4 : 1.6;
      ctx.beginPath();
      ctx.moveTo(-6, -8);
      ctx.lineTo(7, -5.5);
      ctx.lineTo(23, 0);
      ctx.lineTo(7, 5.5);
      ctx.lineTo(-6, 8);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(-2, 0);
      ctx.lineTo(19, 0);
      ctx.stroke();
      break;
    }

    case "BUMPER_SAC": {
      const squash = isFlashing ? 1.2 : 1 + Math.sin(timeSec * 6 + organ.mount.socket) * 0.05;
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

      ctx.strokeStyle = "rgba(255,255,255,0.55)";
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(3, 0, r * 0.52, -1.1, 1.1);
      ctx.stroke();
      break;
    }

    case "HARPOON_TENDRIL": {
      const ready = organ.cooldownTicks === 0;
      ctx.fillStyle = "#134e4a";
      ctx.strokeStyle = "#2dd4bf";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(-2, 0, r * 0.78, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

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
      const recoilOffset = isFlashing ? -4.5 : 0;
      ctx.translate(recoilOffset, 0);

      ctx.fillStyle = "#365314";
      ctx.strokeStyle = "#a3e635";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(-8, -8, 19, 16, 6);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = isFlashing ? "#ffffff" : "#bef264";
      ctx.beginPath();
      ctx.arc(9, 0, 5, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case "GRINDER_MAW": {
      const chomp =
        Math.abs(Math.sin(timeSec * (isFlashing ? 34 : 14) + organ.mount.socket)) * 0.34;
      ctx.fillStyle = "#881337";
      ctx.strokeStyle = "#fb7185";
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(-2, 0, r * 0.72, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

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

      ctx.strokeStyle = "rgba(254, 240, 138, 0.78)";
      ctx.lineWidth = 1.3;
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
      ctx.fillStyle = isFlashing ? "#f8fafc" : "#475569";
      ctx.strokeStyle = isFlashing ? "#ffffff" : "#cbd5e1";
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(-8, 0, r + 10, -0.78, 0.78);
      ctx.arc(-11, 0, r + 2, 0.72, -0.72, true);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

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

function drawProjectiles(
  ctx: CanvasRenderingContext2D,
  snapshot: SimSnapshot,
  timeSec: number
): void {
  for (let i = 0; i < snapshot.projectiles.length; i++) {
    const p = snapshot.projectiles[i];
    const angle = Math.atan2(p.vy, p.vx);

    if (p.kind === "HARPOON") {
      const owner = snapshot.creatures.find((c) => c.id === p.ownerCreatureId);
      if (owner && owner.alive) {
        const org = owner.organs.find((o) => o.mount.socket === p.sourceSocket);
        const ox = org ? org.worldX : owner.x;
        const oy = org ? org.worldY : owner.y;
        ctx.save();
        ctx.strokeStyle = "rgba(45, 212, 191, 0.7)";
        ctx.lineWidth = 2.2;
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
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(13, 0);
      ctx.lineTo(-4, -6.5);
      ctx.lineTo(-1, 0);
      ctx.lineTo(-4, 6.5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    } else if (p.kind === "BOMB_GLOB") {
      // Glowing explosive Bomb Lobber orb!
      const pulse = 1 + Math.sin(timeSec * 26 + p.id) * 0.16;
      ctx.save();
      ctx.translate(p.x, p.y);
      const halo = ctx.createRadialGradient(0, 0, 2, 0, 0, p.radius * 2.1 * pulse);
      halo.addColorStop(0, "#fef08a");
      halo.addColorStop(0.45, "#f97316");
      halo.addColorStop(1, "rgba(239, 68, 68, 0)");
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(0, 0, p.radius * 2.1 * pulse, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#fffbeb";
      ctx.beginPath();
      ctx.arc(0, 0, p.radius * 0.65, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else if (p.kind === "SIEGE_SLUG") {
      // Heavy piercing Siege Mortar bolt!
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(angle);
      ctx.fillStyle = "#d9f99d";
      ctx.strokeStyle = "#84cc16";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(16, 0);
      ctx.lineTo(-8, -7);
      ctx.lineTo(-12, 0);
      ctx.lineTo(-8, 7);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    } else {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(angle);
      const grad = ctx.createRadialGradient(2, 0, 1, 0, 0, p.radius * 1.45);
      grad.addColorStop(0, "#ecfccb");
      grad.addColorStop(0.55, "#a3e635");
      grad.addColorStop(1, "rgba(101, 163, 13, 0)");

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(0, 0, p.radius * 1.5, p.radius * 0.95, 0, 0, Math.PI * 2);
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
      synergyCooldownTicks: 0,
      superheated: false,
    };
  });

  const dummy: CreatureEntity = {
    id: 0,
    blueprintId: blueprint.id,
    name: blueprint.name,
    color: blueprint.color,
    isPlayer: false,
    isClone: false,
    ownerCreatureId: null,
    cloneTicksRemaining: 0,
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
    coreRestitution: SIM_CONFIG.coreRestitution,
    totalMass: SIM_CONFIG.coreMass,
    invMass: 1 / SIM_CONFIG.coreMass,
    momentOfInertia: 1000,
    invInertia: 1 / 1000,
    hp: SIM_CONFIG.coreMaxHp,
    maxHp: SIM_CONFIG.coreMaxHp,
    organs: fakeOrgans,
    mutations: blueprint.mutations ?? [],
    activeSynergies: [],
    chainReactionCooldownTicks: 0,
    mitosisCooldownTicks: 0,
    vampirismSurgeTicks: 0,
    recentBlastHitTicks: 0,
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
