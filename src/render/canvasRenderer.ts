import { CORE_BODY_PLANS, ORGAN_SPECS, SIM_CONFIG, SYNERGY_SPECS } from "../config.ts";
import { computeActiveSynergies } from "../sim/synergies.ts";
import type {
  ArenaToyEntity,
  BiomassBloomEntity,
  CreatureBlueprint,
  CreatureEntity,
  EdibleScrapEntity,
  MountedOrganState,
  OrganId,
  SimSnapshot,
} from "../sim/types.ts";
import type { ParticlePool } from "./particles.ts";

export interface CameraState {
  x: number;
  y: number;
  zoom: number; // world-to-screen scale factor (0.72..1.0 in open water)
}

export interface RenderOptions {
  width: number;
  height: number;
  timeSec: number;
  isTestDrive?: boolean;
  camera?: CameraState;
  shakeAmp?: number;
  showCallouts?: boolean;
  aimWorld?: { x: number; y: number } | null;
}

/**
 * Computes the effective pixels-per-world-unit scale for a given viewport and camera.
 */
export function getEffectiveWorldScale(
  width: number,
  height: number,
  arenaRadius: number,
  isTestDrive: boolean,
  camera?: CameraState
): number {
  if (isTestDrive) {
    const worldSpan = arenaRadius * 2 + 70;
    return (Math.min(width, height) / worldSpan) * (camera?.zoom ?? 1);
  }
  // Open-water dynamic follow-camera: crisp framing ~960px tall base sightline scaled by zoom (0.72..1.0)
  const baseScale = Math.min(width, height) / 760;
  return baseScale * (camera?.zoom ?? 0.9);
}

/**
 * Converts canvas-local CSS pixels into world-space coordinates using the active camera.
 */
export function screenToWorld(
  screenX: number,
  screenY: number,
  width: number,
  height: number,
  arenaRadius: number,
  isTestDrive: boolean,
  camera: CameraState
): { x: number; y: number } {
  const scale = getEffectiveWorldScale(width, height, arenaRadius, isTestDrive, camera);
  const wx = (screenX - width * 0.5) / scale + camera.x;
  const wy = (screenY - height * 0.5) / scale + camera.y;
  return { x: wx, y: wy };
}

/**
 * Smoothly updates the dynamic follow-camera:
 * - Tracks the player creature (or centroid of living fighters if spectating)
 * - Adds subtle ~70px look-ahead toward the mouse cursor
 * - Dynamically adjusts zoom (0.72..1.0) based on creature boundingRadius & speed
 */
export function updateFollowCamera(
  prev: CameraState,
  snapshot: SimSnapshot,
  aimWorld: { x: number; y: number } | null,
  dt: number,
  isTestDrive = false
): CameraState {
  if (isTestDrive) {
    return { x: 0, y: 0, zoom: 1 };
  }

  const player = snapshot.creatures.find((c) => c.isPlayer && c.alive);
  let targetX = prev.x;
  let targetY = prev.y;
  let targetZoom = 0.88;

  if (player) {
    let lookX = 0;
    let lookY = 0;
    if (aimWorld) {
      const dx = aimWorld.x - player.x;
      const dy = aimWorld.y - player.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 20) {
        const pull = Math.min(72, dist * 0.22);
        lookX = (dx / dist) * pull;
        lookY = (dy / dist) * pull;
      }
    }
    targetX = player.x + lookX;
    targetY = player.y + lookY;

    const speed = Math.hypot(player.vx, player.vy);
    const sizePenalty = Math.max(0, (player.boundingRadius - 55) * 0.0018);
    const speedPenalty = Math.min(0.11, (speed / SIM_CONFIG.maxSpeed) * 0.11);
    targetZoom = Math.max(0.72, Math.min(1.0, 0.96 - sizePenalty - speedPenalty));
  } else {
    // Follow centroid of living fighters after KO
    const alive = snapshot.creatures.filter((c) => c.alive && !c.isClone);
    if (alive.length > 0) {
      let sx = 0;
      let sy = 0;
      for (const c of alive) {
        sx += c.x;
        sy += c.y;
      }
      targetX = sx / alive.length;
      targetY = sy / alive.length;
      targetZoom = 0.8;
    }
  }

  const posLerp = 1 - Math.exp(-7.5 * dt);
  const zoomLerp = 1 - Math.exp(-3.8 * dt);
  return {
    x: prev.x + (targetX - prev.x) * posLerp,
    y: prev.y + (targetY - prev.y) * posLerp,
    zoom: prev.zoom + (targetZoom - prev.zoom) * zoomLerp,
  };
}

/**
 * Stateless L2 Procedural Abyssal Hunter Open-Water Canvas 2D Renderer.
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
    aimWorld = null,
  } = opts;
  const camera = opts.camera ?? { x: 0, y: 0, zoom: 1 };

  ctx.save();
  ctx.fillStyle = "#060e16";
  ctx.fillRect(0, 0, width, height);

  // 0. Subtle screen-space parallax abyssal dust/current motes (makes open-water speed unmistakable!)
  if (!isTestDrive) {
    drawParallaxAbyssalMotes(ctx, width, height, camera, timeSec);
  }

  const scale = getEffectiveWorldScale(
    width,
    height,
    snapshot.arenaRadius,
    isTestDrive,
    camera
  );

  const shake = opts.shakeAmp ?? 0;
  const shakeX = shake > 0.25 ? Math.sin(timeSec * 92) * shake : 0;
  const shakeY = shake > 0.25 ? Math.cos(timeSec * 107) * shake : 0;

  ctx.save();
  ctx.translate(width * 0.5 + shakeX, height * 0.5 + shakeY);
  ctx.scale(scale, scale);
  ctx.translate(-camera.x, -camera.y);

  // 1. Open-Water Abyssal Basin, Soft Abyssal Current Arcs & Coordinate Grid
  drawAbyssalStage(ctx, snapshot, timeSec, isTestDrive);

  // 2. Biomass Blooms (Regular Emerald + Golden Apex Bloom)
  drawBiomassBlooms(ctx, snapshot.biomassBlooms, timeSec);

  // 3. Edible Scrap (Drifting Severed Limbs)
  drawEdibleScrap(ctx, snapshot.edibleScrap, timeSec);

  // 4. Physical Arena Toys (Abyssal Reef Rocks & Drifting Spore Mines)
  drawArenaToys(ctx, snapshot.arenaToys, timeSec);

  // 5. Active Elastic Harpoon Tethers
  drawTethers(ctx, snapshot, timeSec);

  // 6. Glowing Whip-Arc Motion Smears (behind creatures)
  particles.renderWhipTrails(ctx);

  // 7. Branching Creatures (Stalks + Synergy Arcs + Organs + Soft-Body Membrane + Core)
  for (let i = 0; i < snapshot.creatures.length; i++) {
    const c = snapshot.creatures[i];
    if (!c.alive) continue;
    drawCreature(ctx, c, timeSec, isTestDrive);
  }

  // 8. Projectiles (Acid Globs, Bomb Globs, Siege Slugs, Harpoons)
  drawProjectiles(ctx, snapshot, timeSec);

  // 9. World-Space Aim Sightline & Reticle (MOUSE_AIM mode)
  if (aimWorld) {
    const player = snapshot.creatures.find((c) => c.isPlayer && c.alive);
    if (player) {
      drawAimReticle(ctx, player, aimWorld, timeSec);
    }
  }

  // 10. Object-Pooled Particles & Floating Combat Callouts
  particles.render(ctx, showCallouts);

  ctx.restore();

  // 11. Screen-Space Off-Screen Edge Chevrons (Enemies & Biomass Blooms)
  if (!isTestDrive) {
    drawOffscreenPointers(ctx, snapshot, width, height, camera, scale, timeSec);
  }

  ctx.restore();
}

function drawParallaxAbyssalMotes(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  camera: CameraState,
  timeSec: number
): void {
  const layers = [
    { parallax: 0.22, count: 32, size: 1.5, alpha: 0.22, color: "#7dd3fc" },
    { parallax: 0.48, count: 24, size: 2.2, alpha: 0.3, color: "#38bdf8" },
  ];
  const pad = 40;
  const spanX = width + pad * 2;
  const spanY = height + pad * 2;

  for (let l = 0; l < layers.length; l++) {
    const layer = layers[l];
    ctx.fillStyle = layer.color;
    for (let i = 0; i < layer.count; i++) {
      const seedX = ((i * 317 + l * 997) % 1000) / 1000;
      const seedY = ((i * 613 + l * 431) % 1000) / 1000;
      const driftX = Math.sin(timeSec * 0.4 + i) * 14;
      const driftY = Math.cos(timeSec * 0.35 + i * 1.3) * 14;
      const rawX = seedX * spanX - camera.x * layer.parallax + driftX;
      const rawY = seedY * spanY - camera.y * layer.parallax + driftY;
      const sx = (((rawX % spanX) + spanX) % spanX) - pad;
      const sy = (((rawY % spanY) + spanY) % spanY) - pad;
      ctx.globalAlpha = layer.alpha * (0.65 + 0.35 * Math.sin(timeSec * 2 + i));
      ctx.beginPath();
      ctx.arc(sx, sy, layer.size, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
}

function drawAbyssalStage(
  ctx: CanvasRenderingContext2D,
  snapshot: SimSnapshot,
  timeSec: number,
  isTestDrive: boolean
): void {
  const arenaR = snapshot.arenaRadius;
  const currentR = snapshot.currentStartRadius;

  // Deep pelagic water basin
  const basinGrad = ctx.createRadialGradient(0, 0, 30, 0, 0, arenaR + 120);
  basinGrad.addColorStop(0, "#0e2536");
  basinGrad.addColorStop(0.55, "#091926");
  basinGrad.addColorStop(0.88, "#07131e");
  basinGrad.addColorStop(1, "#040a11");
  ctx.fillStyle = basinGrad;
  ctx.beginPath();
  ctx.arc(0, 0, arenaR + 120, 0, Math.PI * 2);
  ctx.fill();

  // Subtle pelagic coordinate grid so movement & chasing read crisply
  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, arenaR, 0, Math.PI * 2);
  ctx.clip();

  const gridStep = isTestDrive ? 100 : 180;
  ctx.strokeStyle = "rgba(56, 189, 248, 0.055)";
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  for (let g = -arenaR; g <= arenaR; g += gridStep) {
    ctx.moveTo(g, -arenaR);
    ctx.lineTo(g, arenaR);
    ctx.moveTo(-arenaR, g);
    ctx.lineTo(arenaR, g);
  }
  ctx.stroke();

  // Concentric depth sonar rings
  const ringCount = isTestDrive ? 3 : 5;
  for (let i = 1; i <= ringCount; i++) {
    const ringR = (currentR * i) / (ringCount + 0.3);
    ctx.strokeStyle = `rgba(56, 189, 248, ${(0.075 - i * 0.008).toFixed(3)})`;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([16, 22]);
    ctx.lineDashOffset = (i % 2 === 0 ? 1 : -1) * timeSec * 14;
    ctx.beginPath();
    ctx.arc(0, 0, Math.max(16, ringR), 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // Center Apex Bloom landmark medallion at (0, 0)
  if (!isTestDrive) {
    ctx.strokeStyle = "rgba(251, 191, 36, 0.14)";
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(0, 0, 52, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = "rgba(251, 191, 36, 0.09)";
    ctx.beginPath();
    ctx.moveTo(-22, 0);
    ctx.lineTo(22, 0);
    ctx.moveTo(0, -22);
    ctx.lineTo(0, 22);
    ctx.stroke();
  }
  ctx.restore();

  if (isTestDrive) {
    ctx.strokeStyle = "rgba(56, 189, 248, 0.38)";
    ctx.lineWidth = 2.5;
    ctx.setLineDash([8, 8]);
    ctx.beginPath();
    ctx.arc(0, 0, arenaR - 12, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    return;
  }

  // Soft Inward Abyssal Current band (between currentR = 1040 and arenaR = 1150) — NO lethal lava!
  const currentBand = ctx.createRadialGradient(0, 0, currentR - 15, 0, 0, arenaR + 40);
  currentBand.addColorStop(0, "rgba(20, 184, 166, 0)");
  currentBand.addColorStop(0.55, "rgba(20, 184, 166, 0.12)");
  currentBand.addColorStop(1, "rgba(13, 148, 136, 0.28)");
  ctx.fillStyle = currentBand;
  ctx.beginPath();
  ctx.arc(0, 0, arenaR + 40, 0, Math.PI * 2);
  ctx.fill();

  // Flowing teal current stream arcs sweeping gently around the outer basin
  ctx.save();
  ctx.lineCap = "round";
  for (let band = 0; band < 3; band++) {
    const r = currentR + 18 + band * 34;
    const speed = (band % 2 === 0 ? 1 : -1) * (0.09 + band * 0.03);
    ctx.strokeStyle = `rgba(45, 212, 191, ${(0.22 + band * 0.08).toFixed(2)})`;
    ctx.lineWidth = 2.4 + band * 0.6;
    ctx.setLineDash([42, 68]);
    ctx.lineDashOffset = -timeSec * speed * r;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // Subtle inward-pointing current chevron markers around the perimeter
  const markerCount = 24;
  ctx.strokeStyle = "rgba(94, 234, 212, 0.34)";
  ctx.lineWidth = 2.2;
  const waveShift = ((timeSec * 18) % 24);
  for (let m = 0; m < markerCount; m++) {
    const ang = (m / markerCount) * Math.PI * 2;
    const mr = currentR + 54 - waveShift;
    const cx = Math.cos(ang) * mr;
    const cy = Math.sin(ang) * mr;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(ang + Math.PI); // Point inward
    ctx.beginPath();
    ctx.moveTo(-7, -7);
    ctx.lineTo(4, 0);
    ctx.lineTo(-7, 7);
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
}

function drawBiomassBlooms(
  ctx: CanvasRenderingContext2D,
  blooms: readonly BiomassBloomEntity[],
  timeSec: number
): void {
  for (let i = 0; i < blooms.length; i++) {
    const b = blooms[i];
    const pulse = 1 + Math.sin(timeSec * 5.2 + b.pulsePhase) * 0.1;
    const r = b.radius * pulse;
    const primary = b.isApex ? "#fbbf24" : "#34d399";
    const coreCol = b.isApex ? "#fef9c3" : "#d1fae5";

    ctx.save();
    ctx.translate(b.x, b.y);

    // Radiant water glow
    const halo = ctx.createRadialGradient(0, 0, 4, 0, 0, r * 2.4);
    halo.addColorStop(0, hexToRgba(primary, b.isApex ? 0.55 : 0.4));
    halo.addColorStop(1, hexToRgba(primary, 0));
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(0, 0, r * 2.4, 0, Math.PI * 2);
    ctx.fill();

    // Rotating outer pollen ring
    ctx.save();
    ctx.rotate(timeSec * (b.isApex ? 1.2 : 0.7) + b.pulsePhase);
    ctx.strokeStyle = hexToRgba(primary, 0.65);
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 8]);
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.32, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Blooming organic petals
    const petals = b.isApex ? 8 : 6;
    ctx.fillStyle = hexToRgba(primary, 0.78);
    ctx.strokeStyle = coreCol;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    for (let p = 0; p <= petals * 4; p++) {
      const th = (p / (petals * 4)) * Math.PI * 2;
      const rad = r * (0.72 + Math.abs(Math.sin(th * (petals / 2))) * 0.36);
      const px = Math.cos(th) * rad;
      const py = Math.sin(th) * rad;
      if (p === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // Luminous nutrient nucleus
    ctx.fillStyle = coreCol;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.36, 0, Math.PI * 2);
    ctx.fill();

    // Compact label for Apex Bloom
    if (b.isApex) {
      ctx.font = '800 11px "Outfit", system-ui, sans-serif';
      ctx.textAlign = "center";
      ctx.fillStyle = "#fef08a";
      ctx.fillText("APEX BLOOM", 0, -r - 14);
    }

    ctx.restore();
  }
}

function drawEdibleScrap(
  ctx: CanvasRenderingContext2D,
  scraps: readonly EdibleScrapEntity[],
  timeSec: number
): void {
  for (let i = 0; i < scraps.length; i++) {
    const s = scraps[i];
    const fade = Math.min(1, s.ticksRemaining / 90);
    const pulse = 1 + Math.sin(timeSec * 8 + s.id) * 0.1;

    ctx.save();
    ctx.globalAlpha = fade;
    ctx.translate(s.x, s.y);

    // Emerald edible beacon halo
    const glow = ctx.createRadialGradient(0, 0, 2, 0, 0, s.radius * 2.1 * pulse);
    glow.addColorStop(0, "rgba(52, 211, 153, 0.45)");
    glow.addColorStop(1, "rgba(52, 211, 153, 0)");
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, 0, s.radius * 2.1 * pulse, 0, Math.PI * 2);
    ctx.fill();

    ctx.rotate(s.angle);
    // Tumbling severed bio-chunk polygon
    ctx.fillStyle = s.color;
    ctx.strokeStyle = "#d1fae5";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(s.radius * 0.95, 0);
    ctx.lineTo(s.radius * 0.25, -s.radius * 0.78);
    ctx.lineTo(-s.radius * 0.8, -s.radius * 0.42);
    ctx.lineTo(-s.radius * 0.65, s.radius * 0.62);
    ctx.lineTo(s.radius * 0.35, s.radius * 0.72);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Small "+" heal cross glint
    ctx.strokeStyle = "#ecfdf5";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(-3, 0);
    ctx.lineTo(3, 0);
    ctx.moveTo(0, -3);
    ctx.lineTo(0, 3);
    ctx.stroke();

    ctx.restore();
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

    if (toy.kind === "REEF_ROCK") {
      // Static Abyssal Reef Rock (craggy layered solid cover, gentle bounce e = 0.7)
      const flash = toy.flashTicks > 0;
      const r = toy.radius;

      // Deep seabed shadow
      const shadow = ctx.createRadialGradient(0, 0, r * 0.65, 0, 0, r * 1.45);
      shadow.addColorStop(0, "rgba(2, 6, 12, 0.65)");
      shadow.addColorStop(1, "rgba(2, 6, 12, 0)");
      ctx.fillStyle = shadow;
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.45, 0, Math.PI * 2);
      ctx.fill();

      // Craggy basalt silhouette
      ctx.beginPath();
      const verts = 14;
      for (let v = 0; v <= verts; v++) {
        const theta = (v / verts) * Math.PI * 2;
        const crag = 0.91 + Math.sin(theta * 5 + toy.id) * 0.06 + Math.cos(theta * 3 - toy.id) * 0.04;
        const px = Math.cos(theta) * r * crag;
        const py = Math.sin(theta) * r * crag;
        if (v === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();

      const rockGrad = ctx.createRadialGradient(-r * 0.25, -r * 0.25, 6, 0, 0, r);
      rockGrad.addColorStop(0, flash ? "#94a3b8" : "#334155");
      rockGrad.addColorStop(0.6, "#1e293b");
      rockGrad.addColorStop(1, "#0f172a");
      ctx.fillStyle = rockGrad;
      ctx.fill();
      ctx.strokeStyle = flash ? "#e2e8f0" : "#475569";
      ctx.lineWidth = 2.6;
      ctx.stroke();

      // Inner rocky ridge & subtle bioluminescent algae veins
      ctx.strokeStyle = "rgba(45, 212, 191, 0.26)";
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(-4, -4, r * 0.56, 0.4, 2.5);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(6, 5, r * 0.36, 3.2, 5.4);
      ctx.stroke();
    } else {
      // Drifting Explosive Spore Mine
      if (toy.disabledTicks > 0) {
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

        const glow = ctx.createRadialGradient(0, 0, 3, 0, 0, r * 1.75);
        glow.addColorStop(0, "rgba(251, 146, 60, 0.35)");
        glow.addColorStop(1, "rgba(251, 146, 60, 0)");
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(0, 0, r * 1.75, 0, Math.PI * 2);
        ctx.fill();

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

    const org = src.organs.find((o) => !o.severed && o.node.nodeId === t.sourceNodeId);
    const ax = org ? org.worldX : src.x;
    const ay = org ? org.worldY : src.y;

    const dist = Math.hypot(bx - ax, by - ay);
    const tension = Math.max(0, Math.min(1, (dist - t.restLength) / 220));
    const strokeColor = tension > 0.55 ? "#fbbf24" : "#2dd4bf";

    ctx.save();
    ctx.strokeStyle = strokeColor;
    ctx.globalAlpha = 0.28;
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

  // 0a. Supercharge / Apex Surge Overdrive Aura
  if (creature.apexSurgeTicks > 0 || creature.superchargeTicks > 0) {
    const isApex = creature.apexSurgeTicks > 0;
    const pulse = 1 + Math.sin(timeSec * 12) * 0.06;
    ctx.save();
    ctx.translate(creature.x, creature.y);
    ctx.strokeStyle = isApex ? "rgba(251, 191, 36, 0.72)" : "rgba(52, 211, 153, 0.62)";
    ctx.lineWidth = isApex ? 4 : 3;
    ctx.setLineDash([12, 8]);
    ctx.rotate(timeSec * 2.2);
    ctx.beginPath();
    ctx.arc(0, 0, (creature.boundingRadius + 8) * pulse, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  // 0b. Gravity Stomach active swirl aura while boosting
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

  // 1a. Smooth Tapered Organic Root-Collar Seams linking parent -> child branching nodes
  const organByNodeId = new Map<string, MountedOrganState>();
  const activeConduitSpineIds = new Set<string>();
  for (let i = 0; i < creature.organs.length; i++) {
    organByNodeId.set(creature.organs[i].node.nodeId, creature.organs[i]);
  }
  for (let i = 0; i < creature.activeSynergies.length; i++) {
    const via = creature.activeSynergies[i].viaSpineNodeId;
    if (via) activeConduitSpineIds.add(via);
  }

  for (let i = 0; i < creature.organs.length; i++) {
    const org = creature.organs[i];
    if (org.severed) continue;
    let px = creature.x;
    let py = creature.y;
    let pRadius = creature.coreRadius;
    let parentColor = creature.color;
    if (org.node.parentId !== "CORE") {
      const parent = organByNodeId.get(org.node.parentId);
      if (parent && !parent.severed) {
        px = parent.worldX;
        py = parent.worldY;
        pRadius = parent.radius;
        parentColor = ORGAN_SPECS[parent.node.organId].accentColor;
      }
    }
    drawOrganicRootCollar(
      ctx,
      px,
      py,
      pRadius,
      org.worldX,
      org.worldY,
      org.radius,
      parentColor,
      ORGAN_SPECS[org.node.organId].accentColor,
      org.node.depth
    );
  }

  // 1b. Live Glowing Proximity, Graph & 1-Hop Spine Conduit Synergy Links between active organs
  for (let i = 0; i < creature.activeSynergies.length; i++) {
    const syn = creature.activeSynergies[i];
    const orgA = organByNodeId.get(syn.nodeIdA);
    const orgB = organByNodeId.get(syn.nodeIdB);
    if (
      !orgA ||
      !orgB ||
      orgA.severed ||
      orgB.severed ||
      orgA.disabledTicks > 0 ||
      orgB.disabledTicks > 0
    ) {
      continue;
    }
    const viaSpine = syn.viaSpineNodeId ? organByNodeId.get(syn.viaSpineNodeId) : undefined;
    const spec = SYNERGY_SPECS[syn.id];
    ctx.save();
    ctx.strokeStyle = spec.color;
    ctx.globalAlpha = 0.58 + Math.sin(timeSec * 7 + i) * 0.22;
    ctx.lineWidth = viaSpine ? 3.2 : 2.8;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(orgA.worldX, orgA.worldY);
    if (viaSpine && !viaSpine.severed) {
      ctx.lineTo(viaSpine.worldX, viaSpine.worldY);
    }
    ctx.lineTo(orgB.worldX, orgB.worldY);
    ctx.stroke();
    ctx.restore();
  }

  // 2. Mounted Organs (all 4 mandatory visual states: Idle, Active/Ready, Damaged <45%, Severed scar stub)
  for (let i = 0; i < creature.organs.length; i++) {
    const org = creature.organs[i];
    drawMountedOrgan(
      ctx,
      creature,
      org,
      organByNodeId,
      activeConduitSpineIds.has(org.node.nodeId),
      i,
      timeSec
    );
  }

  // 3. Soft-body wobbling cell membrane around Core
  const r = creature.coreRadius;
  const lobes = 28;
  ctx.save();
  ctx.translate(creature.x, creature.y);
  ctx.rotate(creature.angle);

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
      : creature.apexSurgeTicks > 0
      ? "#fbbf24"
      : creature.color;
  ctx.lineWidth = creature.isPlayer ? 3.4 : 2.3;
  ctx.stroke();
  ctx.setLineDash([]);

  if (creature.isPlayer) {
    ctx.strokeStyle = "rgba(255, 255, 255, 0.78)";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.78, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Core Body-Plan anatomical markings (Dart fins, Drifter rings, Leviathan dorsal plates)
  if (creature.coreBodyPlan === "DART") {
    ctx.strokeStyle = hexToRgba(creature.color, 0.55);
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(r * 0.55, 0);
    ctx.lineTo(-r * 0.48, -r * 0.52);
    ctx.moveTo(r * 0.55, 0);
    ctx.lineTo(-r * 0.48, r * 0.52);
    ctx.stroke();
  } else if (creature.coreBodyPlan === "LEVIATHAN") {
    ctx.strokeStyle = "rgba(226, 232, 240, 0.34)";
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.64, -2.4, -0.75);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.64, 0.75, 2.4);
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

  // Bright forward heading chevron for Player
  if (creature.isPlayer) {
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 2.2;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(r * 0.7, -5);
    ctx.lineTo(r * 0.92, 0);
    ctx.lineTo(r * 0.7, 5);
    ctx.stroke();
  }

  ctx.restore();

  // 4. Compact overhead HP bar (positioned cleanly above core)
  if (!isTestDrive && !creature.isClone) {
    const hpFrac = Math.max(0, Math.min(1, creature.hp / creature.maxHp));
    const barW = 58;
    const barH = 5.5;
    const bx = creature.x - barW * 0.5;
    const by = creature.y - creature.coreRadius - 28;

    ctx.fillStyle = "rgba(4, 10, 16, 0.85)";
    ctx.fillRect(bx - 1, by - 1, barW + 2, barH + 2);

    ctx.fillStyle =
      creature.apexSurgeTicks > 0
        ? "#fbbf24"
        : creature.superchargeTicks > 0
        ? "#34d399"
        : creature.color;
    ctx.fillRect(bx, by, barW * hpFrac, barH);
  }

  ctx.restore();
}

/**
 * Draws a smooth tapered organic root-collar / tendon membrane seamlessly bridging
 * a mounted organ to its parent (Core or parent OrganNode), blending parent tissue
 * color into the organ's accent color.
 */
function drawOrganicRootCollar(
  ctx: CanvasRenderingContext2D,
  px: number,
  py: number,
  parentRadius: number,
  cx: number,
  cy: number,
  childRadius: number,
  parentColor: string,
  childColor: string,
  depth: 1 | 2 | 3
): void {
  const dx = cx - px;
  const dy = cy - py;
  const dist = Math.hypot(dx, dy);
  if (dist < 4) return;

  const ux = dx / dist;
  const uy = dy / dist;
  const nx = -uy;
  const ny = ux;

  // Anchor slightly inside parent & child surfaces so seams never show gaps
  const startDist = Math.max(2, parentRadius * 0.56);
  const endDist = Math.max(startDist + 2, dist - childRadius * 0.36);
  const sx = px + ux * startDist;
  const sy = py + uy * startDist;
  const ex = px + ux * endDist;
  const ey = py + uy * endDist;
  const mx = (sx + ex) * 0.5;
  const my = (sy + ey) * 0.5;

  const baseHalfW = Math.min(parentRadius * 0.54, Math.max(5.5, childRadius * 0.72));
  const childHalfW = Math.max(4.5, childRadius * 0.56);
  const waistHalfW = Math.max(3.2, (baseHalfW + childHalfW) * 0.34);

  const grad = ctx.createLinearGradient(sx, sy, ex, ey);
  grad.addColorStop(0, hexToRgba(parentColor, 0.78));
  grad.addColorStop(0.55, "#0d2233");
  grad.addColorStop(1, hexToRgba(childColor, 0.72));

  ctx.save();
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(sx + nx * baseHalfW, sy + ny * baseHalfW);
  ctx.quadraticCurveTo(
    mx + nx * waistHalfW,
    my + ny * waistHalfW,
    ex + nx * childHalfW,
    ey + ny * childHalfW
  );
  ctx.lineTo(ex - nx * childHalfW, ey - ny * childHalfW);
  ctx.quadraticCurveTo(
    mx - nx * waistHalfW,
    my - ny * waistHalfW,
    sx - nx * baseHalfW,
    sy - ny * baseHalfW
  );
  ctx.closePath();
  ctx.fill();

  // Subtle dark tissue contour along the tapered membrane walls
  ctx.strokeStyle = "rgba(4, 12, 20, 0.65)";
  ctx.lineWidth = depth === 1 ? 1.5 : 1.1;
  ctx.stroke();

  // Thin bioluminescent tendon/nerve filament bridging parent into organ
  ctx.strokeStyle = hexToRgba(childColor, 0.42);
  ctx.lineWidth = depth === 1 ? 1.7 : 1.25;
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.lineTo(ex, ey);
  ctx.stroke();
  ctx.restore();
}

function drawMountedOrgan(
  ctx: CanvasRenderingContext2D,
  creature: CreatureEntity,
  organ: MountedOrganState,
  organByNodeId: ReadonlyMap<string, MountedOrganState>,
  isActiveConduit: boolean,
  index: number,
  timeSec: number
): void {
  // STATE 4: SEVERED — pulsing scar stub anchored on the parent surface until regrown by Scrap/Bloom
  if (organ.severed) {
    let parentX = creature.x;
    let parentY = creature.y;
    let parentR = creature.coreRadius;
    if (organ.node.parentId !== "CORE") {
      const parent = organByNodeId.get(organ.node.parentId);
      if (!parent || parent.severed) return; // Don't draw floating scars on severed branches
      parentX = parent.worldX;
      parentY = parent.worldY;
      parentR = parent.radius;
    }

    const dx = organ.worldX - parentX;
    const dy = organ.worldY - parentY;
    const dist = Math.hypot(dx, dy);
    const dirAng = dist > 1e-4 ? Math.atan2(dy, dx) : organ.worldAngle;
    const stubX = parentX + Math.cos(dirAng) * (parentR * 0.92);
    const stubY = parentY + Math.sin(dirAng) * (parentR * 0.92);
    const pulse = 0.72 + Math.sin(timeSec * 8 + index) * 0.28;

    ctx.save();
    ctx.translate(stubX, stubY);
    ctx.rotate(dirAng);
    // Pulsing dark-crimson cauterized scar socket
    ctx.fillStyle = `rgba(190, 18, 60, ${(0.55 * pulse).toFixed(2)})`;
    ctx.strokeStyle = `rgba(251, 113, 133, ${(0.82 * pulse).toFixed(2)})`;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-3, -4.5);
    ctx.lineTo(3.5, -2.5);
    ctx.lineTo(5.5, 0);
    ctx.lineTo(3.5, 2.5);
    ctx.lineTo(-3, 4.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Inner amber regrow spark point
    ctx.fillStyle = `rgba(253, 224, 71, ${(0.55 * pulse).toFixed(2)})`;
    ctx.beginPath();
    ctx.arc(1, 0, 1.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  const spec = ORGAN_SPECS[organ.node.organId];
  const isFlashing = organ.flashTicks > 0;
  const isDisabled = organ.disabledTicks > 0;
  const r = organ.radius;
  const hpFrac = organ.maxHp > 0 ? Math.max(0, Math.min(1, organ.hp / organ.maxHp)) : 1;
  const isDamaged = hpFrac < SIM_CONFIG.limbDamagedVisualThreshold;
  const isCoolingDown =
    organ.cooldownTicks > 0 && organ.maxCooldownTicks >= 20 && !isDisabled;

  ctx.save();
  ctx.translate(organ.worldX, organ.worldY);
  ctx.rotate(organ.worldAngle);

  if (isDisabled) {
    const regrowTotal = spec.blisterRegrowTicks ?? 360;
    const progress = 1 - organ.disabledTicks / regrowTotal;
    ctx.fillStyle = "rgba(239, 68, 68, 0.16)";
    ctx.beginPath();
    ctx.arc(0, 0, r * (0.45 + progress * 0.45), 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = "rgba(248, 113, 113, 0.75)";
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.8, -Math.PI / 2, -Math.PI / 2 + progress * Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    return;
  }

  // STATE 2 (Cooling): Dim organ body fill slightly while on active cooldown for zero-HUD readability
  if (isCoolingDown) {
    ctx.globalAlpha = 0.68;
  }

  switch (organ.node.organId) {
    case "CALCIFIED_SPINE": {
      // Articulated calcified vertebra bone segment + 1-hop Neural Conduit core
      const breath = 1 + Math.sin(timeSec * 4.5 + index) * 0.03;
      ctx.scale(breath, breath);

      // Lateral bone processes
      ctx.fillStyle = "#64748b";
      ctx.strokeStyle = "#cbd5e1";
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(-4, -r * 0.95);
      ctx.lineTo(3, -r * 0.62);
      ctx.lineTo(r * 0.85, -r * 0.36);
      ctx.lineTo(r * 0.85, r * 0.36);
      ctx.lineTo(3, r * 0.62);
      ctx.lineTo(-4, r * 0.95);
      ctx.lineTo(-r * 0.85, r * 0.45);
      ctx.lineTo(-r * 0.85, -r * 0.45);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Ivory vertebral plate
      const boneGrad = ctx.createRadialGradient(-2, -2, 1, 0, 0, r * 0.9);
      boneGrad.addColorStop(0, isFlashing ? "#ffffff" : "#f8fafc");
      boneGrad.addColorStop(0.65, "#cbd5e1");
      boneGrad.addColorStop(1, "#475569");
      ctx.fillStyle = boneGrad;
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 0.72, r * 0.56, 0, 0, Math.PI * 2);
      ctx.fill();

      // Neural conduit core (pulses bright teal when channeling a 1-hop synergy!)
      const pulse = 0.7 + Math.sin(timeSec * (isActiveConduit ? 11 : 4) + index) * 0.3;
      ctx.fillStyle = isActiveConduit
        ? `rgba(56, 189, 248, ${pulse.toFixed(2)})`
        : "rgba(148, 163, 184, 0.75)";
      ctx.beginPath();
      ctx.arc(0, 0, isActiveConduit ? 3.8 : 2.3, 0, Math.PI * 2);
      ctx.fill();
      if (isActiveConduit) {
        ctx.strokeStyle = "rgba(186, 230, 253, 0.85)";
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.arc(0, 0, 5.4 + pulse * 1.4, 0, Math.PI * 2);
        ctx.stroke();
      }
      break;
    }

    case "JET_FLAGELLA": {
      const thrustActive =
        Math.abs(creature.lastThrottle) > 0.08 || creature.lastBoost || isFlashing;
      const freq = thrustActive ? 24 : 9;
      const amp = thrustActive ? 7.2 : 3.2;

      ctx.strokeStyle = isFlashing ? "#ffffff" : thrustActive ? "#7dd3fc" : "#38bdf8";
      ctx.lineWidth = thrustActive ? 3.0 : 2.1;
      ctx.lineCap = "round";
      for (const offsetY of [-4.0, 4.0]) {
        ctx.beginPath();
        ctx.moveTo(2, offsetY);
        for (let s = 1; s <= 6; s++) {
          const sx = 2 + s * 4.3;
          const sy =
            offsetY + Math.sin(timeSec * freq - s * 0.9 + index) * amp * (s / 6);
          ctx.lineTo(sx, sy);
        }
        ctx.stroke();
      }

      ctx.fillStyle = isFlashing ? "#e0f2fe" : "#0c4a6e";
      ctx.strokeStyle = "#38bdf8";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-6.5, -6.5);
      ctx.lineTo(6.5, -9.2);
      ctx.lineTo(6.5, 9.2);
      ctx.lineTo(-6.5, 6.5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      break;
    }

    case "BONE_SPIKE": {
      const idleBreath = 1 + Math.sin(timeSec * 5 + index) * 0.03;
      ctx.scale(idleBreath, 1);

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
      ctx.arc(-3, 0, r * 0.66, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = organ.superheated
        ? "#e0f2fe"
        : isFlashing
        ? "#fef08a"
        : "#f1f5f9";
      ctx.strokeStyle = organ.superheated ? "#38bdf8" : "#94a3b8";
      ctx.lineWidth = organ.superheated ? 2.4 : 1.6;
      ctx.beginPath();
      ctx.moveTo(-6, -7.5);
      ctx.lineTo(7, -5.2);
      ctx.lineTo(22.5, 0);
      ctx.lineTo(7, 5.2);
      ctx.lineTo(-6, 7.5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(-2, 0);
      ctx.lineTo(18.5, 0);
      ctx.stroke();
      break;
    }

    case "BUMPER_SAC": {
      const squash = isFlashing ? 1.2 : 1 + Math.sin(timeSec * 6 + index) * 0.055;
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
      const breath = 1 + Math.sin(timeSec * 5.2 + index) * 0.04;
      ctx.fillStyle = "#134e4a";
      ctx.strokeStyle = "#2dd4bf";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(-2, 0, r * 0.78 * breath, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = isFlashing ? "#ffffff" : ready ? "#5eead4" : "#0f766e";
      ctx.beginPath();
      ctx.moveTo(2, -3);
      ctx.lineTo(12, -3);
      ctx.lineTo(10, -7);
      ctx.lineTo(20.5, 0);
      ctx.lineTo(10, 7);
      ctx.lineTo(12, 3);
      ctx.lineTo(2, 3);
      ctx.closePath();
      ctx.fill();
      break;
    }

    case "RECOIL_SPITTER": {
      const recoilOffset = isFlashing ? -4.5 : Math.sin(timeSec * 5 + index) * 0.6;
      ctx.translate(recoilOffset, 0);

      ctx.fillStyle = "#365314";
      ctx.strokeStyle = "#a3e635";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(-8.5, -8.5, 20, 17, 6);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = isFlashing ? "#ffffff" : "#bef264";
      ctx.beginPath();
      ctx.arc(9.5, 0, 5.2, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case "GRINDER_MAW": {
      // LARGE Leviathan Maw (r: 19)
      const chomp =
        Math.abs(Math.sin(timeSec * (isFlashing ? 34 : 13) + index)) * 0.34;
      ctx.fillStyle = "#881337";
      ctx.strokeStyle = "#fb7185";
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(-2, 0, r * 0.76, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      for (const sign of [-1, 1]) {
        ctx.save();
        ctx.rotate(sign * (0.16 + chomp));
        ctx.fillStyle = isFlashing ? "#fecdd3" : "#fb7185";
        ctx.beginPath();
        ctx.moveTo(0, sign * 2.5);
        ctx.lineTo(r * 0.96, sign * (r * 0.56));
        ctx.lineTo(r * 1.24, sign * 1.8);
        ctx.lineTo(r * 0.72, sign * 2.8);
        ctx.lineTo(r * 0.5, sign * 5.6);
        ctx.lineTo(r * 0.26, sign * 2.0);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      break;
    }

    case "VOLATILE_BLISTER": {
      const pulse = 1 + Math.sin(timeSec * 9 + index) * 0.1;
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
      // LARGE Chitin Bulwark (r: 20) — curved layered carapace shield
      const sheen = Math.sin(timeSec * 3.5 + index) * 0.12;
      ctx.fillStyle = isFlashing ? "#f8fafc" : "#475569";
      ctx.strokeStyle = isFlashing ? "#ffffff" : "#cbd5e1";
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(-10, 0, r + 11, -0.82, 0.82);
      ctx.arc(-13, 0, r + 1, 0.74, -0.74, true);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.strokeStyle = `rgba(226, 232, 240, ${(0.52 + sheen).toFixed(2)})`;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(-10, 0, r + 6.5, -0.58, 0.58);
      ctx.stroke();
      break;
    }
  }

  ctx.globalAlpha = 1;

  // STATE 3: DAMAGED (< 45% HP) — dark jagged fracture lines + red-orange flicker glow
  if (isDamaged) {
    const flicker = 0.55 + Math.sin(timeSec * 22 + index * 2.1) * 0.45;
    // Red-orange warning flicker halo
    ctx.strokeStyle = `rgba(251, 146, 60, ${(0.72 * flicker).toFixed(2)})`;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.92, 0, Math.PI * 2);
    ctx.stroke();

    // Jagged dark fracture cracks across the limb
    ctx.strokeStyle = "#090d14";
    ctx.lineWidth = 1.9;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(-r * 0.48, -r * 0.38);
    ctx.lineTo(-r * 0.08, -r * 0.06);
    ctx.lineTo(r * 0.36, -r * 0.28);
    ctx.moveTo(-r * 0.08, -r * 0.06);
    ctx.lineTo(r * 0.14, r * 0.44);
    ctx.stroke();

    // Inner glowing fissure highlight
    ctx.strokeStyle = `rgba(239, 68, 68, ${(0.85 * flicker).toFixed(2)})`;
    ctx.lineWidth = 0.9;
    ctx.stroke();
  }

  // Upright overlay space for radial cooldown arc, ready pulse, and HP integrity arc
  ctx.rotate(-organ.worldAngle);

  // STATE 2a: On-organ radial recharge arc while active weapon is cooling down
  if (isCoolingDown) {
    const prog = Math.max(0, Math.min(1, 1 - organ.cooldownTicks / organ.maxCooldownTicks));
    ctx.strokeStyle = "rgba(15, 23, 42, 0.72)";
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(0, 0, r + 2.4, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = spec.accentColor;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(0, 0, r + 2.4, -Math.PI / 2, -Math.PI / 2 + prog * Math.PI * 2);
    ctx.stroke();
  }

  // STATE 2b: Crisp expanding ready-pulse ring the moment cooldown finishes!
  if (organ.readyPulseTicks > 0) {
    const t = 1 - organ.readyPulseTicks / 18;
    const pulseR = r + 2 + t * 11;
    ctx.strokeStyle = hexToRgba(spec.accentColor, (1 - t) * 0.92);
    ctx.lineWidth = 2.6 * (1 - t * 0.5);
    ctx.beginPath();
    ctx.arc(0, 0, pulseR, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Limb HP integrity arc when damaged (< 75% HP)
  if (hpFrac < 0.75) {
    ctx.strokeStyle = isDamaged ? "#fb7185" : "#fbbf24";
    ctx.lineWidth = 2.1;
    ctx.beginPath();
    ctx.arc(0, 0, r + 5.2, -Math.PI / 2, -Math.PI / 2 + hpFrac * Math.PI * 2);
    ctx.stroke();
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
        const org = owner.organs.find(
          (o) => !o.severed && o.node.nodeId === p.sourceNodeId
        );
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

function drawAimReticle(
  ctx: CanvasRenderingContext2D,
  player: CreatureEntity,
  aimWorld: { x: number; y: number },
  timeSec: number
): void {
  const dx = aimWorld.x - player.x;
  const dy = aimWorld.y - player.y;
  const dist = Math.hypot(dx, dy);

  ctx.save();
  // Subtle dashed sightline from player toward mouse world position
  if (dist > player.coreRadius + 24) {
    const ux = dx / dist;
    const uy = dy / dist;
    ctx.strokeStyle = "rgba(103, 232, 249, 0.24)";
    ctx.lineWidth = 1.4;
    ctx.setLineDash([6, 8]);
    ctx.beginPath();
    ctx.moveTo(player.x + ux * (player.coreRadius + 16), player.y + uy * (player.coreRadius + 16));
    ctx.lineTo(aimWorld.x - ux * 16, aimWorld.y - uy * 16);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Crisp world-space reticle ring + crosshairs
  ctx.translate(aimWorld.x, aimWorld.y);
  const pulse = 1 + Math.sin(timeSec * 6) * 0.06;
  ctx.strokeStyle = "rgba(103, 232, 249, 0.85)";
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.arc(0, 0, 11 * pulse, 0, Math.PI * 2);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(-16, 0);
  ctx.lineTo(-7, 0);
  ctx.moveTo(7, 0);
  ctx.lineTo(16, 0);
  ctx.moveTo(0, -16);
  ctx.lineTo(0, -7);
  ctx.moveTo(0, 7);
  ctx.lineTo(0, 16);
  ctx.stroke();

  ctx.fillStyle = "#e0f2fe";
  ctx.beginPath();
  ctx.arc(0, 0, 2.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawOffscreenPointers(
  ctx: CanvasRenderingContext2D,
  snapshot: SimSnapshot,
  width: number,
  height: number,
  camera: CameraState,
  scale: number,
  timeSec: number
): void {
  const margin = 30;
  const halfW = width * 0.5 - margin;
  const halfH = height * 0.5 - margin;

  const drawChevron = (
    wx: number,
    wy: number,
    color: string,
    isBloom: boolean,
    isApex: boolean
  ) => {
    const sx = (wx - camera.x) * scale + width * 0.5;
    const sy = (wy - camera.y) * scale + height * 0.5;
    if (sx >= 18 && sx <= width - 18 && sy >= 18 && sy <= height - 18) {
      return; // On screen!
    }

    const dx = sx - width * 0.5;
    const dy = sy - height * 0.5;
    const ang = Math.atan2(dy, dx);
    const tx = dx !== 0 ? halfW / Math.abs(dx) : Infinity;
    const ty = dy !== 0 ? halfH / Math.abs(dy) : Infinity;
    const t = Math.min(tx, ty);
    const px = width * 0.5 + dx * t;
    const py = height * 0.5 + dy * t;
    const worldDist = Math.round(Math.hypot(wx - camera.x, wy - camera.y) / 10);

    ctx.save();
    ctx.translate(px, py);
    const pulse = isApex ? 1 + Math.sin(timeSec * 8) * 0.14 : 1;
    ctx.scale(pulse, pulse);

    // Arrowhead chevron pointing toward off-screen target
    ctx.save();
    ctx.rotate(ang);
    ctx.fillStyle = color;
    ctx.strokeStyle = "#040a10";
    ctx.lineWidth = 2;
    ctx.beginPath();
    if (isBloom) {
      ctx.moveTo(12, 0);
      ctx.lineTo(0, -8);
      ctx.lineTo(-9, 0);
      ctx.lineTo(0, 8);
      ctx.closePath();
    } else {
      ctx.moveTo(13, 0);
      ctx.lineTo(-9, -8.5);
      ctx.lineTo(-4, 0);
      ctx.lineTo(-9, 8.5);
      ctx.closePath();
    }
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // Compact distance badge tucked slightly inward
    const labelX = -Math.cos(ang) * 20;
    const labelY = -Math.sin(ang) * 20;
    ctx.font = '700 10px "JetBrains Mono", monospace';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "rgba(4, 10, 16, 0.75)";
    ctx.fillText(`${worldDist}m`, labelX + 1, labelY + 1);
    ctx.fillStyle = color;
    ctx.fillText(isApex ? "APEX" : `${worldDist}m`, labelX, labelY);
    ctx.restore();
  };

  for (let i = 0; i < snapshot.creatures.length; i++) {
    const c = snapshot.creatures[i];
    if (!c.alive || c.isPlayer || c.isClone) continue;
    drawChevron(c.x, c.y, c.color, false, false);
  }

  for (let i = 0; i < snapshot.biomassBlooms.length; i++) {
    const b = snapshot.biomassBlooms[i];
    drawChevron(b.x, b.y, b.isApex ? "#fbbf24" : "#34d399", true, b.isApex);
  }
}

/**
 * Renders a standalone animated silhouette of any freeform branching CreatureBlueprint
 * (used for Opponent Scouting in the Lab & Mode Select cards).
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

  const planId = blueprint.coreBodyPlan ?? "DRIFTER";
  const plan = CORE_BODY_PLANS[planId];
  let maxReach: number = plan.radius;
  const fakeOrgans: MountedOrganState[] = blueprint.organs.map((node) => {
    const spec = ORGAN_SPECS[node.organId];
    const reach = Math.hypot(node.localX, node.localY) + spec.radius + 10;
    if (reach > maxReach) maxReach = reach;
    return {
      node: { ...node },
      localX: node.localX,
      localY: node.localY,
      worldX: node.localX,
      worldY: node.localY,
      worldAngle: node.mountAngleRad,
      radius: spec.radius,
      mass: spec.mass,
      restitution: spec.restitution,
      hp: spec.limbMaxHp,
      maxHp: spec.limbMaxHp,
      severed: false,
      cooldownTicks: 0,
      maxCooldownTicks: 0,
      readyPulseTicks: 0,
      disabledTicks: 0,
      flashTicks: 0,
      synergyCooldownTicks: 0,
      superheated: false,
      tipSpeed: 0,
    };
  });

  const dummy: CreatureEntity = {
    id: 0,
    blueprintId: blueprint.id,
    name: blueprint.name,
    color: blueprint.color,
    coreBodyPlan: planId,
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
    coreRadius: plan.radius,
    coreMass: plan.mass,
    turnTorqueMult: plan.turnTorqueMult,
    cruiseMult: plan.cruiseMult,
    boundingRadius: maxReach,
    coreRestitution: SIM_CONFIG.coreRestitution,
    totalMass: plan.mass,
    invMass: 1 / plan.mass,
    momentOfInertia: 1000,
    invInertia: 1 / 1000,
    hp: plan.maxHp,
    maxHp: plan.maxHp,
    organs: fakeOrgans,
    mutations: blueprint.mutations ?? [],
    activeSynergies: computeActiveSynergies(blueprint.organs),
    chainReactionCooldownTicks: 0,
    mitosisCooldownTicks: 0,
    vampirismSurgeTicks: 0,
    superchargeTicks: 0,
    apexSurgeTicks: 0,
    recentBlastHitTicks: 0,
    hitFlashTicks: 0,
    wobblePhase: timeSec * 3,
    wobbleAmp: 0.045,
    alive: true,
    inAbyssalCurrent: false,
    lastThrottle: 0.5,
    lastBoost: false,
  };

  const span = Math.max(150, maxReach * 2.25);
  const scale = Math.min(width, height) / span;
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
