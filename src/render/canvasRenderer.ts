import { CORE_BODY_PLANS, ORGAN_SPECS, SIM_CONFIG, SYNERGY_SPECS } from "../config.ts";
import { ARENA_MAPS } from "../sim/maps.ts";
import { computeActiveSynergies } from "../sim/synergies.ts";
import type {
  ArenaToyEntity,
  BiomassBloomEntity,
  CreatureBlueprint,
  CreatureEntity,
  EdibleScrapEntity,
  ElectricArcVisual,
  InkCloudEntity,
  MountedOrganState,
  OrganDepth,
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
  localCreatureId?: number;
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
  isTestDrive = false,
  localCreatureId?: number
): CameraState {
  if (isTestDrive) {
    return { x: 0, y: 0, zoom: 1 };
  }

  const player =
    localCreatureId !== undefined
      ? snapshot.creatures.find((c) => c.id === localCreatureId && c.alive)
      : snapshot.creatures.find((c) => c.isPlayer && c.alive);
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
    localCreatureId,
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

  // 4b. Ink Vent Viscous Fluid Clouds (slows projectiles & creatures, ignitable via Blisters)
  if (snapshot.inkClouds && snapshot.inkClouds.length > 0) {
    drawInkClouds(ctx, snapshot.inkClouds, timeSec);
  }

  // 5. Active Elastic Harpoon & Bio-Anchor Terrain Tethers
  drawTethers(ctx, snapshot, timeSec);

  // 6. Glowing Whip-Arc Motion Smears (behind creatures)
  particles.renderWhipTrails(ctx);

  // 7. Branching Creatures (Stalks + Synergy Arcs + Organs + Soft-Body Membrane + Core)
  for (let i = 0; i < snapshot.creatures.length; i++) {
    const c = snapshot.creatures[i];
    if (!c.alive) continue;
    const isLocal = localCreatureId !== undefined ? c.id === localCreatureId : c.isPlayer;
    drawCreature(ctx, c, timeSec, isTestDrive, isLocal);
  }

  // 7b. Voltaic Electric Arcs (Tripwires, Discharges, Tesla Tethers)
  if (snapshot.electricArcs && snapshot.electricArcs.length > 0) {
    drawElectricArcs(ctx, snapshot.electricArcs, timeSec);
  }

  // 8. Projectiles (Acid Globs, Bomb Globs, Siege Slugs, Harpoons, Anchor Hooks)
  drawProjectiles(ctx, snapshot, timeSec);

  // 9. World-Space Aim Sightline & Reticle (MOUSE_AIM mode)
  if (aimWorld) {
    const player =
      localCreatureId !== undefined
        ? snapshot.creatures.find((c) => c.id === localCreatureId && c.alive)
        : snapshot.creatures.find((c) => c.isPlayer && c.alive);
    if (player) {
      drawAimReticle(ctx, player, aimWorld, timeSec);
    }
  }

  // 10. Object-Pooled Particles & Floating Combat Callouts
  particles.render(ctx, showCallouts);

  ctx.restore();

  // 11. Screen-Space Off-Screen Edge Chevrons (Enemies & Biomass Blooms)
  if (!isTestDrive) {
    drawOffscreenPointers(ctx, snapshot, width, height, camera, scale, timeSec, localCreatureId);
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
  // 3 depth parallax layers: distant soft bokeh plankton, mid marine snow, near glowing spores
  const layers = [
    { parallax: 0.14, count: 22, size: 4.2, alpha: 0.08, color: "#0ea5e9", soft: true },
    { parallax: 0.3, count: 36, size: 1.5, alpha: 0.24, color: "#7dd3fc", soft: false },
    { parallax: 0.56, count: 24, size: 2.3, alpha: 0.32, color: "#38bdf8", soft: false },
  ];
  const pad = 48;
  const spanX = width + pad * 2;
  const spanY = height + pad * 2;

  for (let l = 0; l < layers.length; l++) {
    const layer = layers[l];
    for (let i = 0; i < layer.count; i++) {
      const seedX = ((i * 317 + l * 997) % 1000) / 1000;
      const seedY = ((i * 613 + l * 431) % 1000) / 1000;
      const driftX = Math.sin(timeSec * (0.35 + l * 0.12) + i) * (12 + l * 4);
      const driftY = Math.cos(timeSec * (0.3 + l * 0.1) + i * 1.3) * (12 + l * 4);
      const rawX = seedX * spanX - camera.x * layer.parallax + driftX;
      const rawY = seedY * spanY - camera.y * layer.parallax + driftY;
      const sx = (((rawX % spanX) + spanX) % spanX) - pad;
      const sy = (((rawY % spanY) + spanY) % spanY) - pad;
      const shimmer = 0.62 + 0.38 * Math.sin(timeSec * (1.6 + l * 0.5) + i * 1.7);
      const r = layer.size * (0.82 + ((i * 19) % 10) * 0.045);

      ctx.globalAlpha = layer.alpha * shimmer;
      ctx.fillStyle = layer.color;
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fill();

      if (layer.soft) {
        ctx.globalAlpha = layer.alpha * shimmer * 0.45;
        ctx.beginPath();
        ctx.arc(sx, sy, r * 2.1, 0, Math.PI * 2);
        ctx.fill();
      }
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

  // Deep pelagic water basin with layered bathymetric depth gradient
  const basinGrad = ctx.createRadialGradient(-arenaR * 0.12, -arenaR * 0.14, 28, 0, 0, arenaR + 140);
  basinGrad.addColorStop(0, "#102c40");
  basinGrad.addColorStop(0.38, "#0b2030");
  basinGrad.addColorStop(0.74, "#081622");
  basinGrad.addColorStop(0.92, "#06101a");
  basinGrad.addColorStop(1, "#03080e");
  ctx.fillStyle = basinGrad;
  ctx.beginPath();
  ctx.arc(0, 0, arenaR + 140, 0, Math.PI * 2);
  ctx.fill();

  // Clipped interior pelagic floor details
  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, arenaR, 0, Math.PI * 2);
  ctx.clip();

  // Gently drifting abyssal caustic light bands (deep-sea sunlight refraction)
  if (!isTestDrive) {
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (let c = 0; c < 4; c++) {
      const ang = c * 1.57 + timeSec * (0.04 + c * 0.012);
      const cx = Math.cos(ang) * arenaR * 0.36;
      const cy = Math.sin(ang * 0.85) * arenaR * 0.34;
      const rad = 340 + c * 65 + Math.sin(timeSec * 0.7 + c) * 35;
      const causticGrad = ctx.createRadialGradient(cx, cy, 10, cx, cy, rad);
      causticGrad.addColorStop(0, "rgba(56, 189, 248, 0.042)");
      causticGrad.addColorStop(0.55, "rgba(20, 184, 166, 0.018)");
      causticGrad.addColorStop(1, "rgba(6, 14, 22, 0)");
      ctx.fillStyle = causticGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, rad, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // Subtle pelagic coordinate grid + crosshair intersections so velocity reads crisply
  const gridStep = isTestDrive ? 100 : 180;
  ctx.strokeStyle = "rgba(56, 189, 248, 0.045)";
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  for (let g = -arenaR; g <= arenaR; g += gridStep) {
    ctx.moveTo(g, -arenaR);
    ctx.lineTo(g, arenaR);
    ctx.moveTo(-arenaR, g);
    ctx.lineTo(arenaR, g);
  }
  ctx.stroke();

  // Subtle glowing depth nodes at major grid intersections
  if (!isTestDrive) {
    ctx.fillStyle = "rgba(125, 211, 252, 0.11)";
    for (let gx = -arenaR + gridStep; gx < arenaR; gx += gridStep * 2) {
      for (let gy = -arenaR + gridStep; gy < arenaR; gy += gridStep * 2) {
        if (gx * gx + gy * gy > currentR * currentR) continue;
        ctx.fillRect(gx - 1.5, gy - 1.5, 3, 3);
      }
    }
  }

  // Concentric depth sonar rings
  const ringCount = isTestDrive ? 3 : 5;
  for (let i = 1; i <= ringCount; i++) {
    const ringR = (currentR * i) / (ringCount + 0.3);
    ctx.strokeStyle = `rgba(56, 189, 248, ${(0.072 - i * 0.008).toFixed(3)})`;
    ctx.lineWidth = 1.4;
    ctx.setLineDash([16, 24]);
    ctx.lineDashOffset = (i % 2 === 0 ? 1 : -1) * timeSec * 12;
    ctx.beginPath();
    ctx.arc(0, 0, Math.max(16, ringR), 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // Center Apex Bloom sanctuary medallion at (0, 0)
  if (!isTestDrive) {
    const medPulse = 1 + Math.sin(timeSec * 2.2) * 0.04;
    const medGlow = ctx.createRadialGradient(0, 0, 6, 0, 0, 74 * medPulse);
    medGlow.addColorStop(0, "rgba(251, 191, 36, 0.08)");
    medGlow.addColorStop(1, "rgba(251, 191, 36, 0)");
    ctx.fillStyle = medGlow;
    ctx.beginPath();
    ctx.arc(0, 0, 74 * medPulse, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = "rgba(251, 191, 36, 0.16)";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(0, 0, 52, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = "rgba(251, 191, 36, 0.1)";
    ctx.setLineDash([6, 8]);
    ctx.beginPath();
    ctx.arc(0, 0, 34, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.beginPath();
    ctx.moveTo(-18, 0);
    ctx.lineTo(18, 0);
    ctx.moveTo(0, -18);
    ctx.lineTo(0, 18);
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

  // Thermal Trench directional jetstream current lanes
  const mapSpec = ARENA_MAPS[snapshot.mapId];
  if (mapSpec && mapSpec.currents.length > 0) {
    for (let i = 0; i < mapSpec.currents.length; i++) {
      const lane = mapSpec.currents[i];
      ctx.save();
      ctx.translate(lane.x, lane.y);
      ctx.rotate(Math.atan2(lane.dirY, lane.dirX));
      const laneGrad = ctx.createLinearGradient(0, -lane.halfWidth, 0, lane.halfWidth);
      laneGrad.addColorStop(0, "rgba(45, 212, 191, 0)");
      laneGrad.addColorStop(0.5, "rgba(45, 212, 191, 0.13)");
      laneGrad.addColorStop(1, "rgba(45, 212, 191, 0)");
      ctx.fillStyle = laneGrad;
      ctx.fillRect(-lane.halfLength, -lane.halfWidth, lane.halfLength * 2, lane.halfWidth * 2);

      // Animated flowing current chevrons inside the jetstream lane
      ctx.strokeStyle = "rgba(94, 234, 212, 0.34)";
      ctx.lineWidth = 2.2;
      ctx.lineCap = "round";
      const spacing = 110;
      const offset = (timeSec * 160) % spacing;
      for (let x = -lane.halfLength + offset; x < lane.halfLength - 24; x += spacing) {
        for (const yOff of [-lane.halfWidth * 0.42, 0, lane.halfWidth * 0.42]) {
          ctx.beginPath();
          ctx.moveTo(x - 10, yOff - 8);
          ctx.lineTo(x + 4, yOff);
          ctx.lineTo(x - 10, yOff + 8);
          ctx.stroke();
        }
      }
      ctx.restore();
    }
  }

  // Soft Inward Abyssal Current OR Searing Lava / Sudden-Death Rim band
  const isHazardRim = snapshot.hasLavaRim || snapshot.suddenDeathActive;
  const currentBand = ctx.createRadialGradient(0, 0, Math.max(20, currentR - 18), 0, 0, arenaR + 48);
  if (isHazardRim) {
    currentBand.addColorStop(0, "rgba(249, 115, 22, 0)");
    currentBand.addColorStop(0.18, "rgba(249, 115, 22, 0.24)");
    currentBand.addColorStop(0.6, "rgba(220, 38, 38, 0.36)");
    currentBand.addColorStop(1, "rgba(127, 29, 29, 0.56)");
  } else {
    currentBand.addColorStop(0, "rgba(20, 184, 166, 0)");
    currentBand.addColorStop(0.5, "rgba(20, 184, 166, 0.12)");
    currentBand.addColorStop(0.85, "rgba(13, 148, 136, 0.25)");
    currentBand.addColorStop(1, "rgba(6, 78, 92, 0.38)");
  }
  ctx.fillStyle = currentBand;
  ctx.beginPath();
  ctx.arc(0, 0, arenaR + 48, 0, Math.PI * 2);
  ctx.fill();

  if (isHazardRim) {
    const rimPulse = 0.72 + Math.sin(timeSec * 9) * 0.22;
    ctx.strokeStyle = `rgba(251, 146, 60, ${rimPulse.toFixed(2)})`;
    ctx.lineWidth = snapshot.suddenDeathActive ? 4.5 : 3.5;
    ctx.beginPath();
    ctx.arc(0, 0, currentR, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Flowing teal current (or molten lava) stream arcs sweeping smoothly around the outer basin
  ctx.save();
  ctx.lineCap = "round";
  for (let band = 0; band < 3; band++) {
    const r = currentR + 18 + band * 34;
    if (r > arenaR + 36) break;
    const speed = (band % 2 === 0 ? 1 : -1) * (0.09 + band * 0.03);
    ctx.strokeStyle = isHazardRim
      ? `rgba(251, 146, 60, ${(0.28 + band * 0.08).toFixed(2)})`
      : `rgba(45, 212, 191, ${(0.22 + band * 0.08).toFixed(2)})`;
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
  ctx.strokeStyle = isHazardRim ? "rgba(253, 186, 116, 0.48)" : "rgba(94, 234, 212, 0.36)";
  ctx.lineWidth = 2.1;
  const waveShift = (timeSec * 18) % 24;
  for (let m = 0; m < markerCount; m++) {
    const ang = (m / markerCount) * Math.PI * 2;
    const mr = currentR + 54 - waveShift;
    const cx = Math.cos(ang) * mr;
    const cy = Math.sin(ang) * mr;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(ang + Math.PI);
    ctx.beginPath();
    ctx.moveTo(-7, -6.5);
    ctx.lineTo(4, 0);
    ctx.lineTo(-7, 6.5);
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
    const pulse = 1 + Math.sin(timeSec * 4.8 + b.pulsePhase) * 0.09;
    const r = b.radius * pulse;
    const primary = b.isApex ? "#fbbf24" : "#34d399";
    const secondary = b.isApex ? "#f59e0b" : "#0d9488";
    const coreCol = b.isApex ? "#fef9c3" : "#d1fae5";

    ctx.save();
    ctx.translate(b.x, b.y);

    // Expanding bioluminescent water ripple ring
    const rippleT = (timeSec * 0.65 + b.pulsePhase) % 1;
    ctx.strokeStyle = hexToRgba(primary, (1 - rippleT) * 0.38);
    ctx.lineWidth = 2 * (1 - rippleT * 0.5);
    ctx.beginPath();
    ctx.arc(0, 0, r * (1.05 + rippleT * 1.45), 0, Math.PI * 2);
    ctx.stroke();

    // Radiant water halo
    const halo = ctx.createRadialGradient(0, 0, 4, 0, 0, r * 2.6);
    halo.addColorStop(0, hexToRgba(primary, b.isApex ? 0.56 : 0.42));
    halo.addColorStop(0.5, hexToRgba(secondary, b.isApex ? 0.22 : 0.16));
    halo.addColorStop(1, hexToRgba(primary, 0));
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(0, 0, r * 2.6, 0, Math.PI * 2);
    ctx.fill();

    // Orbiting luminous pollen spores
    const sporeCount = b.isApex ? 7 : 5;
    for (let s = 0; s < sporeCount; s++) {
      const sa = timeSec * (b.isApex ? 1.5 : 1.05) + (s / sporeCount) * Math.PI * 2 + b.pulsePhase;
      const sr = r * (1.36 + Math.sin(timeSec * 3.5 + s * 2) * 0.14);
      ctx.fillStyle = s % 2 === 0 ? coreCol : primary;
      ctx.globalAlpha = 0.78;
      ctx.beginPath();
      ctx.arc(Math.cos(sa) * sr, Math.sin(sa) * sr, b.isApex ? 2.6 : 2.1, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Outer translucent lotus corolla
    const petals = b.isApex ? 8 : 6;
    ctx.save();
    ctx.rotate(timeSec * (b.isApex ? 0.95 : 0.58) + b.pulsePhase);
    for (let p = 0; p < petals; p++) {
      ctx.save();
      ctx.rotate((p / petals) * Math.PI * 2);
      const petalGrad = ctx.createLinearGradient(0, 0, r * 1.18, 0);
      petalGrad.addColorStop(0, hexToRgba(coreCol, 0.9));
      petalGrad.addColorStop(0.55, hexToRgba(primary, 0.72));
      petalGrad.addColorStop(1, hexToRgba(secondary, 0.28));
      ctx.fillStyle = petalGrad;
      ctx.strokeStyle = hexToRgba(coreCol, 0.75);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(r * 0.62, -r * 0.36, r * 1.12, 0);
      ctx.quadraticCurveTo(r * 0.62, r * 0.36, 0, 0);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();

    // Counter-rotating inner lotus petals
    ctx.save();
    ctx.rotate(-timeSec * (b.isApex ? 0.75 : 0.48) + b.pulsePhase);
    for (let p = 0; p < petals; p++) {
      ctx.save();
      ctx.rotate(((p + 0.5) / petals) * Math.PI * 2);
      ctx.fillStyle = hexToRgba(coreCol, 0.55);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(r * 0.36, -r * 0.2, r * 0.68, 0);
      ctx.quadraticCurveTo(r * 0.36, r * 0.2, 0, 0);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();

    // Luminous nutrient crystal heart
    const heartGrad = ctx.createRadialGradient(-2, -2, 1, 0, 0, r * 0.42);
    heartGrad.addColorStop(0, "#ffffff");
    heartGrad.addColorStop(0.55, coreCol);
    heartGrad.addColorStop(1, primary);
    ctx.fillStyle = heartGrad;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.38, 0, Math.PI * 2);
    ctx.fill();

    if (b.isApex) {
      ctx.font = '800 11px "Outfit", system-ui, sans-serif';
      ctx.textAlign = "center";
      ctx.lineWidth = 3;
      ctx.strokeStyle = "rgba(4, 10, 16, 0.85)";
      ctx.strokeText("APEX BLOOM", 0, -r - 15);
      ctx.fillStyle = "#fef08a";
      ctx.fillText("APEX BLOOM", 0, -r - 15);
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
    const pulse = 1 + Math.sin(timeSec * 8 + s.id) * 0.12;
    const readyToGrab = s.pickupImmunityTicks === 0;

    ctx.save();
    ctx.globalAlpha = fade;
    ctx.translate(s.x, s.y);

    // Bright emerald edible pickup halo
    const glow = ctx.createRadialGradient(0, 0, 3, 0, 0, s.radius * 2.5 * pulse);
    glow.addColorStop(0, readyToGrab ? "rgba(52, 211, 153, 0.58)" : "rgba(251, 113, 133, 0.45)");
    glow.addColorStop(0.6, "rgba(16, 185, 129, 0.18)");
    glow.addColorStop(1, "rgba(52, 211, 153, 0)");
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, 0, s.radius * 2.5 * pulse, 0, Math.PI * 2);
    ctx.fill();

    // Unmistakable rotating pickup ring once fling grace finishes
    if (readyToGrab) {
      ctx.save();
      ctx.rotate(timeSec * 2.1 + s.id);
      ctx.strokeStyle = "rgba(110, 231, 183, 0.85)";
      ctx.lineWidth = 1.8;
      ctx.setLineDash([6, 5]);
      ctx.beginPath();
      ctx.arc(0, 0, s.radius * 1.42 * pulse, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    ctx.save();
    ctx.rotate(s.angle);

    // Trailing severed tissue wisps
    ctx.strokeStyle = hexToRgba(s.color, 0.65);
    ctx.lineWidth = 1.6;
    ctx.lineCap = "round";
    for (const wy of [-4, 4]) {
      ctx.beginPath();
      ctx.moveTo(-s.radius * 0.65, wy);
      ctx.quadraticCurveTo(
        -s.radius * 1.2,
        wy + Math.sin(timeSec * 10 + s.id + wy) * 3.5,
        -s.radius * 1.6,
        wy * 0.7
      );
      ctx.stroke();
    }

    // Recognizable severed-organ silhouette inside the glowing pickup ring
    ctx.fillStyle = s.color;
    ctx.strokeStyle = "#ecfdf5";
    ctx.lineWidth = 1.6;
    const sr = s.radius;
    switch (s.organId) {
      case "BONE_SPIKE":
        ctx.beginPath();
        ctx.moveTo(sr * 1.15, 0);
        ctx.lineTo(-sr * 0.75, -sr * 0.58);
        ctx.lineTo(-sr * 0.45, 0);
        ctx.lineTo(-sr * 0.75, sr * 0.58);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        break;
      case "CHITIN_PLATE":
        ctx.beginPath();
        ctx.arc(0, 0, sr * 0.92, -Math.PI * 0.48, Math.PI * 0.48);
        ctx.lineTo(-sr * 0.25, sr * 0.45);
        ctx.lineTo(-sr * 0.25, -sr * 0.45);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        break;
      case "GRINDER_MAW":
        ctx.beginPath();
        ctx.moveTo(sr * 0.95, -sr * 0.55);
        ctx.lineTo(sr * 0.2, 0);
        ctx.lineTo(sr * 0.95, sr * 0.55);
        ctx.lineTo(-sr * 0.65, sr * 0.65);
        ctx.lineTo(-sr * 0.65, -sr * 0.65);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        break;
      case "CALCIFIED_SPINE":
        ctx.beginPath();
        ctx.roundRect(-sr * 0.8, -sr * 0.36, sr * 1.6, sr * 0.72, 4);
        ctx.fill();
        ctx.stroke();
        break;
      default: {
        const chunkGrad = ctx.createRadialGradient(-2, -2, 1, 0, 0, sr * 1.05);
        chunkGrad.addColorStop(0, "#ecfdf5");
        chunkGrad.addColorStop(0.5, s.color);
        chunkGrad.addColorStop(1, "#064e3b");
        ctx.fillStyle = chunkGrad;
        ctx.beginPath();
        ctx.arc(0, 0, sr * 0.78, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        break;
      }
    }
    ctx.restore();

    // Crisp unrotated organ pickup tag so severed limbs are immediately processable!
    if (readyToGrab) {
      const label = ORGAN_SPECS[s.organId]?.shortLabel?.toUpperCase() ?? "LIMB";
      ctx.font = '800 9.5px "Outfit", system-ui, sans-serif';
      ctx.textAlign = "center";
      ctx.lineWidth = 3;
      ctx.strokeStyle = "rgba(4, 10, 16, 0.88)";
      ctx.strokeText(`+ ${label}`, 0, s.radius * 1.95 + 7);
      ctx.fillStyle = "#a7f3d0";
      ctx.fillText(`+ ${label}`, 0, s.radius * 1.95 + 7);
    }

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
      // Layered Abyssal Volcanic Reef Rock + swaying bioluminescent coral fronds
      const flash = toy.flashTicks > 0;
      const r = toy.radius;

      // Deep bathymetric drop shadow
      const shadow = ctx.createRadialGradient(5, 7, r * 0.55, 5, 7, r * 1.52);
      shadow.addColorStop(0, "rgba(2, 6, 12, 0.72)");
      shadow.addColorStop(0.7, "rgba(2, 6, 12, 0.24)");
      shadow.addColorStop(1, "rgba(2, 6, 12, 0)");
      ctx.fillStyle = shadow;
      ctx.beginPath();
      ctx.arc(5, 7, r * 1.52, 0, Math.PI * 2);
      ctx.fill();

      // Gently swaying bioluminescent sea-fronds peeking from under reef edge
      ctx.lineCap = "round";
      for (let f = 0; f < 5; f++) {
        const fa = (f / 5) * Math.PI * 2 + toy.id * 1.1;
        const sway = Math.sin(timeSec * 2.4 + f * 1.7 + toy.id) * 0.24;
        const bx = Math.cos(fa) * r * 0.88;
        const by = Math.sin(fa) * r * 0.88;
        const tx = Math.cos(fa + sway) * r * 1.19;
        const ty = Math.sin(fa + sway) * r * 1.19;
        ctx.strokeStyle = f % 2 === 0 ? "rgba(45, 212, 191, 0.42)" : "rgba(56, 189, 248, 0.34)";
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.quadraticCurveTo(
          (bx + tx) * 0.5 - Math.sin(fa) * 5,
          (by + ty) * 0.5 + Math.cos(fa) * 5,
          tx,
          ty
        );
        ctx.stroke();
        ctx.fillStyle = f % 2 === 0 ? "rgba(153, 246, 228, 0.65)" : "rgba(125, 211, 252, 0.55)";
        ctx.beginPath();
        ctx.arc(tx, ty, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }

      // Outer craggy basalt silhouette
      ctx.beginPath();
      const verts = 16;
      for (let v = 0; v <= verts; v++) {
        const theta = (v / verts) * Math.PI * 2;
        const crag =
          0.92 +
          Math.sin(theta * 5 + toy.id) * 0.055 +
          Math.cos(theta * 3 - toy.id) * 0.04;
        const px = Math.cos(theta) * r * crag;
        const py = Math.sin(theta) * r * crag;
        if (v === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();

      const rockGrad = ctx.createRadialGradient(-r * 0.28, -r * 0.28, 5, 0, 0, r * 1.05);
      rockGrad.addColorStop(0, flash ? "#cbd5e1" : "#3b4c63");
      rockGrad.addColorStop(0.55, "#1e293b");
      rockGrad.addColorStop(1, "#0b1322");
      ctx.fillStyle = rockGrad;
      ctx.fill();
      ctx.strokeStyle = flash ? "#f8fafc" : "#475569";
      ctx.lineWidth = 2.4;
      ctx.stroke();

      // Raised inner basalt plateau shelf with top-left light catch
      ctx.beginPath();
      for (let v = 0; v <= 10; v++) {
        const theta = (v / 10) * Math.PI * 2;
        const pr = r * (0.56 + Math.sin(theta * 4 + toy.id * 2) * 0.07);
        const px = -r * 0.08 + Math.cos(theta) * pr;
        const py = -r * 0.08 + Math.sin(theta) * pr;
        if (v === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fillStyle = flash ? "rgba(226, 232, 240, 0.35)" : "rgba(51, 65, 85, 0.62)";
      ctx.fill();
      ctx.strokeStyle = "rgba(148, 163, 184, 0.35)";
      ctx.lineWidth = 1.3;
      ctx.stroke();

      // Bioluminescent hydrothermal lichen veins & barnacle pores
      ctx.strokeStyle = "rgba(45, 212, 191, 0.38)";
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(-4, -4, r * 0.44, 0.3, 2.3);
      ctx.stroke();
      ctx.strokeStyle = "rgba(56, 189, 248, 0.3)";
      ctx.beginPath();
      ctx.arc(6, 5, r * 0.3, 3.1, 5.2);
      ctx.stroke();

      // Subtle glowing coral barnacle dots
      for (let b = 0; b < 3; b++) {
        const ba = toy.id * 2.1 + b * 2.2;
        const br = r * 0.34;
        ctx.fillStyle = "rgba(94, 234, 212, 0.42)";
        ctx.beginPath();
        ctx.arc(Math.cos(ba) * br, Math.sin(ba) * br, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      // Drifting Explosive Spore Mine — barbed abyssal sea-urchin pod
      if (toy.disabledTicks > 0) {
        const progress = 1 - toy.disabledTicks / SIM_CONFIG.sporeMineRespawnTicks;
        ctx.fillStyle = "rgba(251, 146, 60, 0.08)";
        ctx.beginPath();
        ctx.arc(0, 0, toy.radius * (0.4 + progress * 0.35), 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "rgba(251, 146, 60, 0.48)";
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(0, 0, toy.radius * 0.72, -Math.PI / 2, -Math.PI / 2 + progress * Math.PI * 2);
        ctx.stroke();
      } else {
        const isArmed = Boolean(toy.armedTicks && toy.armedTicks > 0);
        const speed = Math.hypot(toy.vx, toy.vy);

        // Armed billiard depth-charge: fiery velocity comet tail + blast preview + fuse arc
        if (isArmed) {
          const fuseFrac = Math.max(
            0,
            Math.min(1, (toy.armedTicks ?? 0) / Math.max(1, SIM_CONFIG.sporeMineArmFuseTicks))
          );
          if (speed > 60) {
            const velAng = Math.atan2(toy.vy, toy.vx);
            ctx.save();
            ctx.rotate(velAng);
            const tailLen = Math.min(130, 32 + speed * 0.22);
            const tailGrad = ctx.createLinearGradient(0, 0, -tailLen, 0);
            tailGrad.addColorStop(0, "rgba(254, 240, 138, 0.78)");
            tailGrad.addColorStop(0.45, "rgba(249, 115, 22, 0.45)");
            tailGrad.addColorStop(1, "rgba(239, 68, 68, 0)");
            ctx.fillStyle = tailGrad;
            ctx.beginPath();
            ctx.moveTo(0, -toy.radius * 0.85);
            ctx.lineTo(-tailLen, 0);
            ctx.lineTo(0, toy.radius * 0.85);
            ctx.closePath();
            ctx.fill();
            ctx.restore();
          }

          // Pulsing blast-radius warning preview
          const dangerPulse = 0.28 + Math.sin(timeSec * 24) * 0.14;
          ctx.save();
          ctx.strokeStyle = `rgba(248, 113, 113, ${dangerPulse.toFixed(2)})`;
          ctx.lineWidth = 2;
          ctx.setLineDash([10, 8]);
          ctx.beginPath();
          ctx.arc(0, 0, SIM_CONFIG.sporeMineExplosionRadius * 0.52, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);

          // Crisp fuse countdown ring around the live mine
          ctx.strokeStyle = "rgba(254, 240, 138, 0.96)";
          ctx.lineWidth = 3.5;
          ctx.beginPath();
          ctx.arc(
            0,
            0,
            toy.radius * 1.65,
            -Math.PI / 2,
            -Math.PI / 2 + fuseFrac * Math.PI * 2
          );
          ctx.stroke();
          ctx.restore();
        }

        ctx.rotate(toy.angle + timeSec * (isArmed ? 2.8 : 0.45));
        const pulse = 1 + Math.sin(timeSec * (isArmed ? 28 : 8) + toy.pulsePhase) * (isArmed ? 0.16 : 0.075);
        const r = toy.radius * pulse;

        // Warm danger aura
        const glow = ctx.createRadialGradient(0, 0, 3, 0, 0, r * (isArmed ? 2.6 : 1.9));
        glow.addColorStop(0, isArmed ? "rgba(239, 68, 68, 0.78)" : "rgba(251, 146, 60, 0.44)");
        glow.addColorStop(0.55, isArmed ? "rgba(249, 115, 22, 0.34)" : "rgba(234, 88, 12, 0.14)");
        glow.addColorStop(1, "rgba(251, 146, 60, 0)");
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(0, 0, r * (isArmed ? 2.6 : 1.9), 0, Math.PI * 2);
        ctx.fill();

        // 8 tapered barbed trigger spines with glowing amber sensor tips
        for (let s = 0; s < 8; s++) {
          const a = (s / 8) * Math.PI * 2;
          ctx.save();
          ctx.rotate(a);
          ctx.fillStyle = "#9a3412";
          ctx.strokeStyle = "#fdba74";
          ctx.lineWidth = 1.1;
          ctx.beginPath();
          ctx.moveTo(r * 0.72, -3.1);
          ctx.lineTo(r * 1.28, 0);
          ctx.lineTo(r * 0.72, 3.1);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = "#fef08a";
          ctx.beginPath();
          ctx.arc(r * 1.26, 0, 1.7, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }

        // Translucent pressurized amber-crimson body
        const mineGrad = ctx.createRadialGradient(-r * 0.25, -r * 0.25, 2, 0, 0, r);
        mineGrad.addColorStop(0, "#fef9c3");
        mineGrad.addColorStop(0.38, "#f97316");
        mineGrad.addColorStop(0.8, "#9a3412");
        mineGrad.addColorStop(1, "#431407");
        ctx.fillStyle = mineGrad;
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "#fed7aa";
        ctx.lineWidth = 1.8;
        ctx.stroke();

        // Internal pressurized spore vacuoles
        for (let v = 0; v < 3; v++) {
          const va = (v / 3) * Math.PI * 2 + timeSec * 1.2;
          ctx.fillStyle = "rgba(254, 240, 138, 0.45)";
          ctx.beginPath();
          ctx.arc(Math.cos(va) * r * 0.34, Math.sin(va) * r * 0.34, r * 0.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    ctx.restore();
  }
}

function drawInkClouds(
  ctx: CanvasRenderingContext2D,
  clouds: readonly InkCloudEntity[],
  timeSec: number
): void {
  for (let i = 0; i < clouds.length; i++) {
    const cloud = clouds[i];
    const fade = Math.max(0.12, Math.min(1, cloud.ticksRemaining / 45));
    const isIgnited = cloud.ignitedTicks > 0;
    const pulse = 1 + Math.sin(timeSec * (isIgnited ? 22 : 3.4) + cloud.id) * (isIgnited ? 0.06 : 0.03);
    const r = cloud.radius * pulse;

    ctx.save();
    ctx.translate(cloud.x, cloud.y);
    ctx.globalAlpha = fade;

    // Deep abyssal violet-indigo fluid plume with radial falloff
    const plumeGrad = ctx.createRadialGradient(0, 0, r * 0.14, 0, 0, r);
    if (isIgnited) {
      plumeGrad.addColorStop(0, "rgba(251, 113, 133, 0.56)");
      plumeGrad.addColorStop(0.55, "rgba(168, 85, 247, 0.44)");
      plumeGrad.addColorStop(1, "rgba(76, 29, 149, 0)");
    } else {
      plumeGrad.addColorStop(0, "rgba(49, 18, 92, 0.68)");
      plumeGrad.addColorStop(0.58, "rgba(88, 28, 135, 0.44)");
      plumeGrad.addColorStop(0.86, "rgba(59, 7, 100, 0.18)");
      plumeGrad.addColorStop(1, "rgba(30, 27, 75, 0)");
    }
    ctx.fillStyle = plumeGrad;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();

    // Organic drifting billowing lobes
    for (let l = 0; l < 5; l++) {
      const a = (l / 5) * Math.PI * 2 + timeSec * (cloud.hasWhirlpool ? 1.6 : 0.32) + cloud.id;
      const dist = r * 0.44;
      const lr = r * (0.42 + (l % 2) * 0.09);
      ctx.fillStyle = isIgnited
        ? "rgba(244, 114, 182, 0.16)"
        : "rgba(126, 34, 206, 0.18)";
      ctx.beginPath();
      ctx.arc(Math.cos(a) * dist, Math.sin(a) * dist, lr, 0, Math.PI * 2);
      ctx.fill();
    }

    // Subtle swirling drag perimeter ring
    ctx.strokeStyle = isIgnited
      ? "rgba(253, 186, 116, 0.85)"
      : cloud.hasWhirlpool
      ? "rgba(216, 180, 254, 0.52)"
      : "rgba(168, 85, 247, 0.34)";
    ctx.lineWidth = isIgnited ? 3 : 1.8;
    ctx.setLineDash(isIgnited ? [10, 6] : [14, 14]);
    ctx.rotate(timeSec * (cloud.hasWhirlpool ? -2.2 : 0.45));
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.92, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // WHIRLPOOL_GULLET inward spiral vortex ribbons
    if (cloud.hasWhirlpool) {
      ctx.strokeStyle = "rgba(233, 213, 255, 0.42)";
      ctx.lineWidth = 2;
      ctx.lineCap = "round";
      for (let arm = 0; arm < 3; arm++) {
        ctx.save();
        ctx.rotate((arm / 3) * Math.PI * 2 + timeSec * 2.8);
        ctx.beginPath();
        for (let s = 0; s <= 12; s++) {
          const frac = s / 12;
          const ang = frac * 2.6;
          const rad = r * 0.82 * (1 - frac * 0.85);
          const px = Math.cos(ang) * rad;
          const py = Math.sin(ang) * rad;
          if (s === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.stroke();
        ctx.restore();
      }
    }

    // DEPTH_CHARGE_PLUME ignited countdown ring
    if (isIgnited) {
      const fuseFrac = Math.max(
        0,
        Math.min(1, cloud.ignitedTicks / Math.max(1, SIM_CONFIG.synergyDepthChargeFuseTicks))
      );
      ctx.strokeStyle = "#fef08a";
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.65, -Math.PI / 2, -Math.PI / 2 + fuseFrac * Math.PI * 2);
      ctx.stroke();
    }

    ctx.restore();
  }
}

function drawElectricArcs(
  ctx: CanvasRenderingContext2D,
  arcs: readonly ElectricArcVisual[],
  timeSec: number
): void {
  for (let i = 0; i < arcs.length; i++) {
    const a = arcs[i];
    const dx = a.x2 - a.x1;
    const dy = a.y2 - a.y1;
    const dist = Math.hypot(dx, dy);
    if (dist < 4) continue;

    const alpha = Math.max(0.15, Math.min(1, a.ticksRemaining / 10));
    const ux = dx / dist;
    const uy = dy / dist;
    const nx = -uy;
    const ny = ux;
    const segments = Math.max(5, Math.min(14, Math.floor(dist / 22)));
    const jitterAmp = a.kind === "TRIPWIRE" ? 6.5 : 11;
    const flickerSeed = Math.floor(timeSec * 40) + a.id * 17;

    const ptsX: number[] = [];
    const ptsY: number[] = [];
    for (let s = 0; s <= segments; s++) {
      const frac = s / segments;
      let offset = 0;
      if (s > 0 && s < segments) {
        const wave = Math.sin(flickerSeed * 1.37 + s * 4.71 + i * 2.3);
        offset = wave * jitterAmp * Math.sin(frac * Math.PI);
      }
      ptsX.push(a.x1 + dx * frac + nx * offset);
      ptsY.push(a.y1 + dy * frac + ny * offset);
    }

    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    // Outer electric violet-indigo bloom
    ctx.globalAlpha = alpha * 0.42;
    ctx.strokeStyle = a.kind === "TETHER" ? "#a5b4fc" : "#818cf8";
    ctx.lineWidth = a.kind === "TRIPWIRE" ? 6.5 : 9.5;
    ctx.beginPath();
    ctx.moveTo(ptsX[0], ptsY[0]);
    for (let s = 1; s <= segments; s++) ctx.lineTo(ptsX[s], ptsY[s]);
    ctx.stroke();

    // Bright cyan-white arc core
    ctx.globalAlpha = alpha * 0.96;
    ctx.strokeStyle = "#e0e7ff";
    ctx.lineWidth = a.kind === "TRIPWIRE" ? 1.8 : 2.5;
    ctx.beginPath();
    ctx.moveTo(ptsX[0], ptsY[0]);
    for (let s = 1; s <= segments; s++) ctx.lineTo(ptsX[s], ptsY[s]);
    ctx.stroke();

    // Terminal crackle glow at endpoints
    ctx.fillStyle = "#ffffff";
    ctx.globalAlpha = alpha * 0.85;
    ctx.beginPath();
    ctx.arc(a.x1, a.y1, 3.2, 0, Math.PI * 2);
    ctx.arc(a.x2, a.y2, 3.6, 0, Math.PI * 2);
    ctx.fill();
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
    const isTerrainAnchor =
      t.anchorWorldX !== undefined && t.anchorWorldY !== undefined;
    if (isTerrainAnchor) {
      bx = t.anchorWorldX!;
      by = t.anchorWorldY!;
    } else if (t.targetToyId && t.targetToyId > 0) {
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
    const strokeColor = t.electrified
      ? "#818cf8"
      : isTerrainAnchor
      ? tension > 0.55
        ? "#5eead4"
        : "#14b8a6"
      : tension > 0.55
      ? "#fbbf24"
      : "#2dd4bf";

    ctx.save();
    // Outer bioluminescent tendon glow
    ctx.strokeStyle = strokeColor;
    ctx.globalAlpha = (t.electrified ? 0.38 : 0.24) + tension * 0.14;
    ctx.lineWidth = (t.electrified ? 12 : 10) + tension * 3;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    ctx.stroke();

    // Vibrating organic sinew cable (or taut anchor cable)
    ctx.globalAlpha = 0.96;
    ctx.lineWidth = (isTerrainAnchor ? 3.0 : 2.6) + tension * 1.6;
    ctx.beginPath();
    const segments = 16;
    const perpX = dist > 1 ? -(by - ay) / dist : 0;
    const perpY = dist > 1 ? (bx - ax) / dist : 1;
    const amp = (1 - tension * 0.65) * (isTerrainAnchor ? 3.2 : 5.2);
    for (let s = 0; s <= segments; s++) {
      const frac = s / segments;
      const wave =
        Math.sin(frac * Math.PI) * Math.sin(frac * 18 - timeSec * 26) * amp;
      const px = ax + (bx - ax) * frac + perpX * wave;
      const py = ay + (by - ay) * frac + perpY * wave;
      if (s === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();

    // TESLA_TETHER crackling lightning filament overlay
    if (t.electrified) {
      ctx.strokeStyle = "#e0e7ff";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (let s = 0; s <= 10; s++) {
        const frac = s / 10;
        const j =
          s > 0 && s < 10
            ? Math.sin(timeSec * 48 + s * 3.7 + i) * 6.5 * Math.sin(frac * Math.PI)
            : 0;
        const px = ax + (bx - ax) * frac + perpX * j;
        const py = ay + (by - ay) * frac + perpY * j;
        if (s === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }

    // Traveling tension pulses gliding from target back to winch
    ctx.fillStyle = t.electrified ? "#e0e7ff" : "#ffffff";
    for (let p = 0; p < 3; p++) {
      const frac = 1 - ((timeSec * (1.8 + tension * 1.4) + p / 3) % 1);
      const px = ax + (bx - ax) * frac;
      const py = ay + (by - ay) * frac;
      ctx.globalAlpha = 0.85 * Math.sin(frac * Math.PI);
      ctx.beginPath();
      ctx.arc(px, py, 2.4, 0, Math.PI * 2);
      ctx.fill();
    }

    // Latched barb or terrain clamp ring at target
    ctx.globalAlpha = 1;
    ctx.fillStyle = strokeColor;
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(bx, by, isTerrainAnchor ? 7.2 : 5.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    if (isTerrainAnchor) {
      ctx.strokeStyle = "#99f6e4";
      ctx.lineWidth = 1.8;
      for (let prong = 0; prong < 3; prong++) {
        const pa = (prong / 3) * Math.PI * 2 + timeSec * 0.4;
        ctx.beginPath();
        ctx.moveTo(bx + Math.cos(pa) * 5, by + Math.sin(pa) * 5);
        ctx.lineTo(bx + Math.cos(pa) * 11, by + Math.sin(pa) * 11);
        ctx.stroke();
      }
    }
    ctx.restore();
  }
}

function drawCreature(
  ctx: CanvasRenderingContext2D,
  creature: CreatureEntity,
  timeSec: number,
  isTestDrive: boolean,
  isLocal = creature.isPlayer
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

  // 0c. Chitin Armor-Crack turn-stagger indicator (drawn outside boundingRadius so never hidden by organs!)
  if (creature.turnStaggerTicks > 0) {
    const pulse = 0.72 + Math.sin(timeSec * 28) * 0.25;
    const ringR = Math.max(creature.coreRadius + 16, creature.boundingRadius + 9);
    ctx.save();
    ctx.translate(creature.x, creature.y);

    // Outer fractured amber stagger halo
    ctx.strokeStyle = `rgba(251, 191, 36, ${pulse.toFixed(2)})`;
    ctx.lineWidth = 4.2;
    ctx.setLineDash([12, 8]);
    ctx.rotate(-timeSec * 6.4);
    ctx.beginPath();
    ctx.arc(0, 0, ringR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // 3 amber fracture chevrons orbiting the staggered predator
    ctx.strokeStyle = "#fde68a";
    ctx.lineWidth = 2.6;
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI * 2;
      ctx.save();
      ctx.rotate(a);
      ctx.beginPath();
      ctx.moveTo(ringR + 8, -6);
      ctx.lineTo(ringR + 1, 0);
      ctx.lineTo(ringR + 8, 6);
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  }

  // 0d. Hydrodynamic Wake Slipstream drafting bow-wave & speed chevrons
  if (creature.slipstreamTicks > 0) {
    const spd = Math.hypot(creature.vx, creature.vy);
    const velAng = spd > 10 ? Math.atan2(creature.vy, creature.vx) : creature.angle;
    const bowR = Math.max(creature.coreRadius + 10, creature.boundingRadius * 0.72);
    const pulse = 0.72 + Math.sin(timeSec * 22) * 0.22;
    ctx.save();
    ctx.translate(creature.x, creature.y);
    ctx.rotate(velAng);

    // Luminous cyan bow-wave slipstream arc ahead of the creature
    ctx.strokeStyle = `rgba(56, 189, 248, ${(pulse * 0.85).toFixed(2)})`;
    ctx.lineWidth = 4.5;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.arc(4, 0, bowR, -Math.PI * 0.42, Math.PI * 0.42);
    ctx.stroke();

    // Crisp white-cyan inner speed chevron
    ctx.strokeStyle = `rgba(224, 242, 254, ${(pulse * 0.92).toFixed(2)})`;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(bowR + 11, 0);
    ctx.lineTo(bowR - 2, -13);
    ctx.moveTo(bowR + 11, 0);
    ctx.lineTo(bowR - 2, 13);
    ctx.stroke();

    // Twin swept hydrodynamic slipstream ribbons along the flanks
    for (const side of [-1, 1]) {
      const yOff = side * (bowR * 0.88);
      ctx.strokeStyle = `rgba(103, 232, 249, ${(pulse * 0.78).toFixed(2)})`;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(bowR * 0.45, yOff * 0.72);
      ctx.quadraticCurveTo(-bowR * 0.2, yOff * 1.08, -bowR * 1.25, yOff * 1.28);
      ctx.stroke();
    }
    ctx.restore();
  }

  // 0e. Voltaic Hydro-Disrupt crackling soft-CC halo
  if (creature.hydroDisruptTicks > 0) {
    const pulse = 0.68 + Math.sin(timeSec * 32 + creature.id) * 0.28;
    const ringR = Math.max(creature.coreRadius + 12, creature.boundingRadius + 5);
    ctx.save();
    ctx.translate(creature.x, creature.y);
    ctx.strokeStyle = `rgba(129, 140, 248, ${pulse.toFixed(2)})`;
    ctx.lineWidth = 2.6;
    ctx.setLineDash([7, 7]);
    ctx.rotate(timeSec * 4.8);
    ctx.beginPath();
    ctx.arc(0, 0, ringR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  const plan = CORE_BODY_PLANS[creature.coreBodyPlan];

  // 0f. Siphonophore Articulated Nerve Cord + Rear Pendulum Lobe (behind organs)
  if (plan.hasArticulatedTail && plan.tailRadius) {
    const tx = creature.tailWorldX;
    const ty = creature.tailWorldY;
    const tr = plan.tailRadius;
    const tailAng = creature.angle + creature.tailAngleOffset;

    // Flexible translucent muscular nerve bridge linking Core -> Tail Lobe
    const dx = tx - creature.x;
    const dy = ty - creature.y;
    const dist = Math.hypot(dx, dy);
    if (dist > 4) {
      const nx = -dy / dist;
      const ny = dx / dist;
      const mx = (creature.x + tx) * 0.5;
      const my = (creature.y + ty) * 0.5;
      ctx.save();
      const bridgeGrad = ctx.createLinearGradient(creature.x, creature.y, tx, ty);
      bridgeGrad.addColorStop(0, hexToRgba(creature.color, 0.72));
      bridgeGrad.addColorStop(0.5, "#1e1b4b");
      bridgeGrad.addColorStop(1, hexToRgba(creature.color, 0.78));
      ctx.fillStyle = bridgeGrad;
      ctx.beginPath();
      ctx.moveTo(creature.x + nx * 8.5, creature.y + ny * 8.5);
      ctx.quadraticCurveTo(mx + nx * 5.2, my + ny * 5.2, tx + nx * 7.5, ty + ny * 7.5);
      ctx.lineTo(tx - nx * 7.5, ty - ny * 7.5);
      ctx.quadraticCurveTo(mx - nx * 5.2, my - ny * 5.2, creature.x - nx * 8.5, creature.y - ny * 8.5);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = hexToRgba(creature.color, 0.62);
      ctx.lineWidth = 1.6;
      ctx.stroke();

      // Bioluminescent central nerve filament pulsing along bridge
      ctx.strokeStyle = "#f0abfc";
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.moveTo(creature.x, creature.y);
      ctx.lineTo(tx, ty);
      ctx.stroke();
      ctx.restore();
    }

    // Articulated Rear Pendulum Lobe
    ctx.save();
    ctx.translate(tx, ty);
    ctx.rotate(tailAng);
    const tailGrad = ctx.createRadialGradient(-tr * 0.25, -tr * 0.25, 2, 0, 0, tr * 1.15);
    tailGrad.addColorStop(0, hexToRgba(creature.color, 0.76));
    tailGrad.addColorStop(0.55, "#3b0764");
    tailGrad.addColorStop(1, "#0b1322");
    ctx.fillStyle = tailGrad;
    ctx.strokeStyle = creature.hitFlashTicks > 0 ? "#ffffff" : creature.color;
    ctx.lineWidth = isLocal ? 2.8 : 2.1;
    ctx.beginPath();
    ctx.ellipse(0, 0, tr * 1.1, tr * 0.92, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Inner luminescent ganglion core inside rear lobe
    ctx.fillStyle = "rgba(240, 171, 252, 0.55)";
    ctx.beginPath();
    ctx.arc(0, 0, tr * 0.36, 0, Math.PI * 2);
    ctx.fill();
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
    if (org.node.parentId === "CORE" && org.node.mountSegment === "TAIL" && plan.hasArticulatedTail) {
      px = creature.tailWorldX;
      py = creature.tailWorldY;
      pRadius = plan.tailRadius ?? creature.coreRadius * 0.65;
    } else if (org.node.parentId !== "CORE") {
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

  // 1b. Live Glowing Proximity, Graph, 1-Hop Spine Conduit & Drifter Core Conduit Synergy Links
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
    ctx.lineWidth = viaSpine ? 3.2 : syn.viaCoreConduit ? 2.6 : 2.8;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(orgA.worldX, orgA.worldY);
    if (viaSpine && !viaSpine.severed) {
      ctx.lineTo(viaSpine.worldX, viaSpine.worldY);
      ctx.lineTo(orgB.worldX, orgB.worldY);
    } else if (syn.viaCoreConduit) {
      ctx.quadraticCurveTo(creature.x, creature.y, orgB.worldX, orgB.worldY);
    } else {
      ctx.lineTo(orgB.worldX, orgB.worldY);
    }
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

  // 3. Living Organism Core Body-Plan (distinct Dart / Drifter / Leviathan silhouette + internal organelles)
  const r = creature.coreRadius;
  const speed = Math.hypot(creature.vx, creature.vy);
  ctx.save();
  ctx.translate(creature.x, creature.y);
  ctx.rotate(creature.angle);

  // Soft bioluminescent outer halo
  const auraRadius = isLocal ? r * 1.98 : r * 1.62;
  const auraGrad = ctx.createRadialGradient(0, 0, r * 0.35, 0, 0, auraRadius);
  auraGrad.addColorStop(0, hexToRgba(creature.color, isLocal ? 0.36 : 0.24));
  auraGrad.addColorStop(0.6, hexToRgba(creature.color, isLocal ? 0.1 : 0.06));
  auraGrad.addColorStop(1, hexToRgba(creature.color, 0));
  ctx.fillStyle = auraGrad;
  ctx.beginPath();
  ctx.arc(0, 0, auraRadius, 0, Math.PI * 2);
  ctx.fill();

  // DART swept translucent lateral hydro-fins (drawn behind main membrane)
  if (creature.coreBodyPlan === "DART") {
    const finWave = Math.sin(timeSec * (7 + Math.min(8, speed * 0.02)) + creature.id) * 0.14;
    for (const sign of [-1, 1]) {
      ctx.save();
      ctx.rotate(sign * finWave);
      const finGrad = ctx.createLinearGradient(r * 0.4, 0, -r * 1.1, sign * r * 1.15);
      finGrad.addColorStop(0, hexToRgba(creature.color, 0.55));
      finGrad.addColorStop(1, hexToRgba(creature.color, 0.08));
      ctx.fillStyle = finGrad;
      ctx.strokeStyle = hexToRgba(creature.color, 0.72);
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(r * 0.52, sign * r * 0.32);
      ctx.quadraticCurveTo(r * 0.02, sign * r * 1.18, -r * 0.92, sign * r * 1.05);
      ctx.quadraticCurveTo(-r * 0.58, sign * r * 0.62, -r * 0.68, sign * r * 0.24);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  // Distinct Core membrane contour per Body-Plan
  const lobes = 32;
  ctx.beginPath();
  for (let i = 0; i <= lobes; i++) {
    const theta = (i / lobes) * Math.PI * 2;
    const w1 = Math.sin(theta * 3 + creature.wobblePhase) * creature.wobbleAmp;
    const w2 = Math.cos(theta * 5 - creature.wobblePhase * 1.3) * creature.wobbleAmp * 0.45;
    let rad = r * (1 + w1 + w2);
    if (creature.coreBodyPlan === "DART") {
      // Streamlined predatory teardrop silhouette (+X forward)
      rad *= 1 + Math.cos(theta) * 0.14 - Math.sin(theta) * Math.sin(theta) * 0.08;
    } else if (creature.coreBodyPlan === "LEVIATHAN") {
      // Broad sculpted hex-organic dreadnought hull
      rad *= 1 + Math.cos(theta * 6) * 0.038;
    }
    const px = Math.cos(theta) * rad;
    const py = Math.sin(theta) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();

  const bodyGrad = ctx.createRadialGradient(-r * 0.28, -r * 0.26, 3, 0, 0, r * 1.18);
  if (creature.hitFlashTicks > 0) {
    bodyGrad.addColorStop(0, "#ffffff");
    bodyGrad.addColorStop(0.55, creature.color);
    bodyGrad.addColorStop(1, "#0f172a");
  } else {
    bodyGrad.addColorStop(0, hexToRgba(creature.color, 0.72));
    bodyGrad.addColorStop(0.45, hexToRgba(creature.color, 0.34));
    bodyGrad.addColorStop(0.84, "#0d2234");
    bodyGrad.addColorStop(1, "#081420");
  }
  ctx.fillStyle = bodyGrad;
  ctx.fill();

  // Clipped internal living-cell anatomy (vacuoles, mitochondria, carapace plates, dorsal ridges)
  ctx.save();
  ctx.clip();

  // Internal drifting cytoplasm vacuoles & organic granules
  for (let v = 0; v < 4; v++) {
    const va = v * 1.6 + timeSec * 0.45 + creature.id;
    const vr = r * (0.34 + (v % 2) * 0.2);
    const vx = Math.cos(va) * vr - r * 0.12;
    const vy = Math.sin(va) * vr;
    ctx.fillStyle = hexToRgba(creature.color, 0.18);
    ctx.strokeStyle = hexToRgba("#ffffff", 0.18);
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.arc(vx, vy, r * (0.11 + (v % 2) * 0.05), 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // Body-plan specific internal / dorsal structures
  if (creature.coreBodyPlan === "DART") {
    // Sleek central bioluminescent dorsal nerve spine
    ctx.strokeStyle = hexToRgba("#e0f2fe", 0.58);
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(r * 0.65, 0);
    ctx.lineTo(-r * 0.72, 0);
    ctx.stroke();

    ctx.strokeStyle = hexToRgba(creature.color, 0.65);
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(r * 0.45, 0);
    ctx.lineTo(-r * 0.52, -r * 0.52);
    ctx.moveTo(r * 0.45, 0);
    ctx.lineTo(-r * 0.52, r * 0.52);
    ctx.stroke();
  } else if (creature.coreBodyPlan === "LEVIATHAN") {
    // Overlapping sculpted armored dorsal plates & glowing gill vents
    for (const segX of [-r * 0.36, -r * 0.04, r * 0.26]) {
      ctx.strokeStyle = "rgba(203, 213, 225, 0.32)";
      ctx.fillStyle = "rgba(15, 23, 42, 0.32)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(segX - r * 0.2, 0, r * 0.62, -0.95, 0.95);
      ctx.stroke();
    }
    // Bioluminescent flank vents
    ctx.strokeStyle = hexToRgba(creature.color, 0.68);
    ctx.lineWidth = 2;
    ctx.lineCap = "round";
    for (const sign of [-1, 1]) {
      for (let g = 0; g < 3; g++) {
        const gx = -r * 0.34 + g * (r * 0.22);
        ctx.beginPath();
        ctx.moveTo(gx, sign * r * 0.58);
        ctx.lineTo(gx - 5, sign * r * 0.78);
        ctx.stroke();
      }
    }
  } else {
    // DRIFTER: Coiled bioluminescent organelle ribbons inside translucent cytoplasm
    ctx.strokeStyle = hexToRgba(creature.color, 0.38);
    ctx.lineWidth = 1.8;
    ctx.lineCap = "round";
    for (const sign of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(-r * 0.14, sign * r * 0.32, r * 0.24, sign > 0 ? 0.2 : -2.6, sign > 0 ? 2.6 : -0.2);
      ctx.stroke();
    }
  }

  // Translucent wet specular meniscus highlight (gives 3D gelatinous depth)
  const specGrad = ctx.createRadialGradient(-r * 0.32, -r * 0.36, 1, -r * 0.24, -r * 0.28, r * 0.68);
  specGrad.addColorStop(0, "rgba(255, 255, 255, 0.34)");
  specGrad.addColorStop(0.55, "rgba(255, 255, 255, 0.08)");
  specGrad.addColorStop(1, "rgba(255, 255, 255, 0)");
  ctx.fillStyle = specGrad;
  ctx.beginPath();
  ctx.ellipse(-r * 0.22, -r * 0.3, r * 0.55, r * 0.3, -0.4, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore(); // End Core clip

  // Outer living membrane outline
  if (creature.isClone) {
    ctx.setLineDash([5, 4]);
  }
  ctx.strokeStyle =
    creature.hitFlashTicks > 0
      ? "#ffffff"
      : creature.apexSurgeTicks > 0
      ? "#fbbf24"
      : creature.color;
  ctx.lineWidth = isLocal ? 3.3 : 2.3;
  ctx.stroke();
  ctx.setLineDash([]);

  // NAUTILUS Pearl-Amber Chambered Rear Armor Shell (150° rear arc)
  if (creature.coreBodyPlan === "NAUTILUS") {
    const halfArc = (plan.rearArmorArcRad || (150 * Math.PI) / 180) * 0.5;
    const outerR = r + 7.5;
    const innerR = r * 0.72;

    ctx.save();
    const shellGrad = ctx.createRadialGradient(-r * 0.4, -r * 0.2, 4, 0, 0, outerR);
    shellGrad.addColorStop(0, "#fef3c7");
    shellGrad.addColorStop(0.45, "#f59e0b");
    shellGrad.addColorStop(0.82, "#92400e");
    shellGrad.addColorStop(1, "#451a03");
    ctx.fillStyle = shellGrad;
    ctx.strokeStyle = "#fde68a";
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(0, 0, outerR, Math.PI - halfArc, Math.PI + halfArc);
    ctx.arc(0, 0, innerR, Math.PI + halfArc, Math.PI - halfArc, true);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Chambered shell septa ribs
    ctx.strokeStyle = "rgba(255, 251, 235, 0.55)";
    ctx.lineWidth = 1.5;
    for (let s = -2; s <= 2; s++) {
      const sa = Math.PI + s * (halfArc * 0.36);
      ctx.beginPath();
      ctx.moveTo(Math.cos(sa) * innerR, Math.sin(sa) * innerR);
      ctx.lineTo(Math.cos(sa) * outerR, Math.sin(sa) * outerR);
      ctx.stroke();
    }

    // Subtle pearlescent rim sheen
    ctx.strokeStyle = "rgba(255, 255, 255, 0.45)";
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(0, 0, outerR - 2.6, Math.PI - halfArc * 0.82, Math.PI + halfArc * 0.82);
    ctx.stroke();
    ctx.restore();
  }

  // Crisp player identification inner membrane ring
  if (isLocal) {
    ctx.strokeStyle = "rgba(255, 255, 255, 0.72)";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.8, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Inner pulsing dual-ring nucleus
  const nucPulse = 1 + Math.sin(timeSec * 4.5 + creature.id) * 0.09;
  const nucGrad = ctx.createRadialGradient(-5, -1, 1, -4, 0, r * 0.36 * nucPulse);
  nucGrad.addColorStop(0, "rgba(255, 255, 255, 0.75)");
  nucGrad.addColorStop(0.45, hexToRgba(creature.color, 0.55));
  nucGrad.addColorStop(1, hexToRgba(creature.color, 0.08));
  ctx.fillStyle = nucGrad;
  ctx.beginPath();
  ctx.arc(-4, 0, r * 0.36 * nucPulse, 0, Math.PI * 2);
  ctx.fill();

  // Expressive directional twin eyes (+X forward) with glowing iris + specular catchlight
  const eyeX = r * (creature.coreBodyPlan === "DART" ? 0.46 : 0.42);
  const eyeY = r * (creature.coreBodyPlan === "LEVIATHAN" ? 0.31 : 0.28);
  const eyeR = creature.isClone ? 3.5 : creature.coreBodyPlan === "LEVIATHAN" ? 6.0 : 5.2;
  for (const sign of [-1, 1]) {
    // Socket shadow
    ctx.fillStyle = "#030712";
    ctx.beginPath();
    ctx.arc(eyeX, sign * eyeY, eyeR + 0.8, 0, Math.PI * 2);
    ctx.fill();
    // Luminous iris ring
    ctx.fillStyle = isLocal ? "#bae6fd" : hexToRgba(creature.color, 0.92);
    ctx.beginPath();
    ctx.arc(eyeX + 0.6, sign * eyeY, eyeR * 0.76, 0, Math.PI * 2);
    ctx.fill();
    // Dark predator pupil
    ctx.fillStyle = "#020617";
    ctx.beginPath();
    ctx.arc(eyeX + 1.4, sign * eyeY, eyeR * 0.44, 0, Math.PI * 2);
    ctx.fill();
    // Wet highlight catchlight
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(eyeX + 0.5, sign * eyeY - eyeR * 0.24, eyeR * 0.24, 0, Math.PI * 2);
    ctx.fill();
  }

  // Bright forward heading chevron for Player
  if (isLocal) {
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 2.1;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(r * 0.72, -5);
    ctx.lineTo(r * 0.95, 0);
    ctx.lineTo(r * 0.72, 5);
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

    ctx.fillStyle = "rgba(4, 10, 16, 0.86)";
    ctx.beginPath();
    ctx.roundRect(bx - 1.5, by - 1.5, barW + 3, barH + 3, 3);
    ctx.fill();

    ctx.fillStyle =
      creature.apexSurgeTicks > 0
        ? "#fbbf24"
        : creature.superchargeTicks > 0
        ? "#34d399"
        : creature.color;
    if (hpFrac > 0) {
      ctx.beginPath();
      ctx.roundRect(bx, by, Math.max(2, barW * hpFrac), barH, 2);
      ctx.fill();
    }
  }

  ctx.restore();
}

/**
 * Draws a lush tapered organic root-collar / striated muscle-tendon seam bridging
 * a mounted organ to its parent (Core or parent OrganNode), blending parent tissue
 * color into the organ's accent color with wet edge speculars & nerve filaments.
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
  depth: OrganDepth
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
  const startDist = Math.max(2, parentRadius * 0.54);
  const endDist = Math.max(startDist + 2, dist - childRadius * 0.34);
  const sx = px + ux * startDist;
  const sy = py + uy * startDist;
  const ex = px + ux * endDist;
  const ey = py + uy * endDist;
  const mx = (sx + ex) * 0.5;
  const my = (sy + ey) * 0.5;

  const baseHalfW = Math.min(parentRadius * 0.56, Math.max(5.8, childRadius * 0.76));
  const childHalfW = Math.max(4.6, childRadius * 0.58);
  const waistHalfW = Math.max(3.4, (baseHalfW + childHalfW) * 0.35);

  const grad = ctx.createLinearGradient(sx, sy, ex, ey);
  grad.addColorStop(0, hexToRgba(parentColor, 0.82));
  grad.addColorStop(0.5, "#0d2436");
  grad.addColorStop(1, hexToRgba(childColor, 0.78));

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

  // Dark contoured membrane edges
  ctx.strokeStyle = "rgba(4, 12, 20, 0.72)";
  ctx.lineWidth = depth === 1 ? 1.5 : 1.1;
  ctx.stroke();

  // Subtle wet translucent rim highlight along upper tendon wall
  ctx.strokeStyle = "rgba(255, 255, 255, 0.22)";
  ctx.lineWidth = 1.0;
  ctx.beginPath();
  ctx.moveTo(sx + nx * baseHalfW * 0.65, sy + ny * baseHalfW * 0.65);
  ctx.quadraticCurveTo(
    mx + nx * waistHalfW * 0.6,
    my + ny * waistHalfW * 0.6,
    ex + nx * childHalfW * 0.6,
    ey + ny * childHalfW * 0.6
  );
  ctx.stroke();

  // Bioluminescent central nerve filament bridging parent into organ
  ctx.strokeStyle = hexToRgba(childColor, 0.52);
  ctx.lineWidth = depth === 1 ? 1.8 : 1.3;
  ctx.lineCap = "round";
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
  // STATE 4: SEVERED — pulsing cauterized scar stub anchored on the parent surface until regrown
  if (organ.severed) {
    const plan = CORE_BODY_PLANS[creature.coreBodyPlan];
    let parentX = creature.x;
    let parentY = creature.y;
    let parentR = creature.coreRadius;
    if (
      organ.node.parentId === "CORE" &&
      organ.node.mountSegment === "TAIL" &&
      plan.hasArticulatedTail
    ) {
      parentX = creature.tailWorldX;
      parentY = creature.tailWorldY;
      parentR = plan.tailRadius ?? creature.coreRadius * 0.65;
    } else if (organ.node.parentId !== "CORE") {
      const parent = organByNodeId.get(organ.node.parentId);
      if (!parent || parent.severed) return;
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
    ctx.fillStyle = `rgba(190, 18, 60, ${(0.58 * pulse).toFixed(2)})`;
    ctx.strokeStyle = `rgba(251, 113, 133, ${(0.86 * pulse).toFixed(2)})`;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-3.2, -5);
    ctx.lineTo(3.8, -2.6);
    ctx.lineTo(6.2, 0);
    ctx.lineTo(3.8, 2.6);
    ctx.lineTo(-3.2, 5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = `rgba(253, 224, 71, ${(0.65 * pulse).toFixed(2)})`;
    ctx.beginPath();
    ctx.arc(1.2, 0, 1.9, 0, Math.PI * 2);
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
    const budR = r * (0.42 + progress * 0.48);
    const budGrad = ctx.createRadialGradient(0, 0, 1, 0, 0, budR);
    budGrad.addColorStop(0, "rgba(254, 202, 202, 0.35)");
    budGrad.addColorStop(1, "rgba(239, 68, 68, 0.14)");
    ctx.fillStyle = budGrad;
    ctx.beginPath();
    ctx.arc(0, 0, budR, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = "rgba(248, 113, 113, 0.8)";
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.82, -Math.PI / 2, -Math.PI / 2 + progress * Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    return;
  }

  // STATE 2 (Cooling): Dim organ body fill while on active cooldown for zero-HUD readability
  if (isCoolingDown) {
    ctx.globalAlpha = 0.68;
  }

  switch (organ.node.organId) {
    case "CALCIFIED_SPINE": {
      // Sculpted ivory vertebra bone segment + glowing 1-hop Neural Conduit relay
      const breath = 1 + Math.sin(timeSec * 4.5 + index) * 0.03;
      ctx.scale(breath, breath);

      // Lateral ossified wing spurs
      const spurGrad = ctx.createLinearGradient(0, -r, 0, r);
      spurGrad.addColorStop(0, "#94a3b8");
      spurGrad.addColorStop(0.5, "#475569");
      spurGrad.addColorStop(1, "#94a3b8");
      ctx.fillStyle = spurGrad;
      ctx.strokeStyle = "#cbd5e1";
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(-4.5, -r * 0.98);
      ctx.quadraticCurveTo(1, -r * 0.64, r * 0.88, -r * 0.38);
      ctx.lineTo(r * 0.92, r * 0.38);
      ctx.quadraticCurveTo(1, r * 0.64, -4.5, r * 0.98);
      ctx.lineTo(-r * 0.88, r * 0.46);
      ctx.lineTo(-r * 0.88, -r * 0.46);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Enamel vertebral core plate with top-left wet specular
      const boneGrad = ctx.createRadialGradient(-2.5, -2.5, 1, 0, 0, r * 0.95);
      boneGrad.addColorStop(0, isFlashing ? "#ffffff" : "#f8fafc");
      boneGrad.addColorStop(0.58, "#cbd5e1");
      boneGrad.addColorStop(1, "#475569");
      ctx.fillStyle = boneGrad;
      ctx.strokeStyle = "#64748b";
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 0.74, r * 0.58, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Neural conduit synapse node (blazes bright cyan with pulse ring when bridging synergy)
      const pulse = 0.7 + Math.sin(timeSec * (isActiveConduit ? 11 : 4) + index) * 0.3;
      if (isActiveConduit) {
        const synGlow = ctx.createRadialGradient(0, 0, 1, 0, 0, r * 0.85);
        synGlow.addColorStop(0, "rgba(125, 211, 252, 0.85)");
        synGlow.addColorStop(1, "rgba(56, 189, 248, 0)");
        ctx.fillStyle = synGlow;
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.85, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = isActiveConduit
        ? `rgba(125, 211, 252, ${pulse.toFixed(2)})`
        : "rgba(100, 116, 139, 0.85)";
      ctx.beginPath();
      ctx.arc(0, 0, isActiveConduit ? 3.9 : 2.3, 0, Math.PI * 2);
      ctx.fill();

      if (isActiveConduit) {
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.arc(0, 0, 1.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "rgba(186, 230, 253, 0.88)";
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.arc(0, 0, 5.2 + pulse * 1.5, 0, Math.PI * 2);
        ctx.stroke();
      }
      break;
    }

    case "JET_FLAGELLA": {
      // Translucent siphon bell + 3 layered animated undulating cilia strands
      const thrustActive =
        Math.abs(creature.lastThrottle) > 0.08 || creature.lastBoost || isFlashing;
      const freq = thrustActive ? 25 : 9;
      const amp = thrustActive ? 7.4 : 3.2;

      // 3 tapered waving flagella ribbons (outer pair + delicate glowing central filament)
      ctx.lineCap = "round";
      const strands = [
        { y: -4.4, width: thrustActive ? 2.8 : 2.0, len: 4.4, col: isFlashing ? "#ffffff" : "#38bdf8", phase: 0 },
        { y: 0, width: thrustActive ? 2.1 : 1.4, len: 5.0, col: isFlashing ? "#ffffff" : "#bae6fd", phase: 1.4 },
        { y: 4.4, width: thrustActive ? 2.8 : 2.0, len: 4.4, col: isFlashing ? "#ffffff" : "#38bdf8", phase: 2.8 },
      ];
      for (const st of strands) {
        ctx.strokeStyle = st.col;
        ctx.lineWidth = st.width;
        ctx.beginPath();
        ctx.moveTo(3, st.y);
        for (let s = 1; s <= 6; s++) {
          const sx = 3 + s * st.len;
          const sy =
            st.y + Math.sin(timeSec * freq - s * 0.92 + index + st.phase) * amp * (s / 6);
          ctx.lineTo(sx, sy);
        }
        ctx.stroke();
      }

      // Peristaltic pressurized propulsion bell
      const squeeze = thrustActive ? 1 + Math.sin(timeSec * 28 + index) * 0.08 : 1;
      const bellGrad = ctx.createLinearGradient(-7, -9, 7, 9);
      bellGrad.addColorStop(0, isFlashing ? "#f0f9ff" : "#075985");
      bellGrad.addColorStop(0.55, isFlashing ? "#bae6fd" : "#0c4a6e");
      bellGrad.addColorStop(1, "#082f49");
      ctx.fillStyle = bellGrad;
      ctx.strokeStyle = thrustActive ? "#7dd3fc" : "#38bdf8";
      ctx.lineWidth = 1.9;
      ctx.beginPath();
      ctx.moveTo(-7, -6.2 * squeeze);
      ctx.quadraticCurveTo(0, -8.8 * squeeze, 7, -9.4);
      ctx.quadraticCurveTo(9, 0, 7, 9.4);
      ctx.quadraticCurveTo(0, 8.8 * squeeze, -7, 6.2 * squeeze);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Glowing internal siphon intake band
      ctx.strokeStyle = thrustActive ? "#e0f2fe" : "rgba(125, 211, 252, 0.55)";
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(1.5, -5.8);
      ctx.quadraticCurveTo(3.2, 0, 1.5, 5.8);
      ctx.stroke();
      break;
    }

    case "BONE_SPIKE": {
      // Fluted ivory predator lance with ossified root cuff & Superheated plasma arcs
      const idleBreath = 1 + Math.sin(timeSec * 5 + index) * 0.03;
      ctx.scale(idleBreath, 1);

      if (organ.superheated) {
        const glow = ctx.createRadialGradient(10, 0, 2, 10, 0, 26);
        glow.addColorStop(0, "rgba(186, 230, 253, 0.92)");
        glow.addColorStop(0.45, "rgba(56, 189, 248, 0.45)");
        glow.addColorStop(1, "rgba(56, 189, 248, 0)");
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(10, 0, 26, 0, Math.PI * 2);
        ctx.fill();
      }

      // Ossified cartilage socket cuff
      ctx.fillStyle = "#334155";
      ctx.strokeStyle = "#64748b";
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.arc(-4, 0, r * 0.72, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Enamel ivory serrated lance blade
      const bladeGrad = ctx.createLinearGradient(-6, -8, 23, 8);
      if (organ.superheated) {
        bladeGrad.addColorStop(0, "#bae6fd");
        bladeGrad.addColorStop(0.5, "#f0f9ff");
        bladeGrad.addColorStop(1, "#38bdf8");
      } else if (isFlashing) {
        bladeGrad.addColorStop(0, "#fef9c3");
        bladeGrad.addColorStop(1, "#ffffff");
      } else {
        bladeGrad.addColorStop(0, "#cbd5e1");
        bladeGrad.addColorStop(0.45, "#f8fafc");
        bladeGrad.addColorStop(1, "#e2e8f0");
      }
      ctx.fillStyle = bladeGrad;
      ctx.strokeStyle = organ.superheated ? "#38bdf8" : "#64748b";
      ctx.lineWidth = organ.superheated ? 2.2 : 1.5;
      ctx.beginPath();
      ctx.moveTo(-6, -7.8);
      ctx.lineTo(3, -6.5);
      ctx.lineTo(6, -4.6);
      ctx.lineTo(10, -5.2);
      ctx.lineTo(23.5, 0);
      ctx.lineTo(10, 5.2);
      ctx.lineTo(6, 4.6);
      ctx.lineTo(3, 6.5);
      ctx.lineTo(-6, 7.8);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Center specular fuller ridge
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 1.5;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(-2, 0);
      ctx.lineTo(19.5, 0);
      ctx.stroke();

      // Crackling electric arcs when Superheated Lance synergy is active
      if (organ.superheated) {
        ctx.strokeStyle = "#e0f2fe";
        ctx.lineWidth = 1.2;
        const j = Math.sin(timeSec * 38 + index) * 3.5;
        ctx.beginPath();
        ctx.moveTo(0, -4);
        ctx.lineTo(8, -2 + j);
        ctx.lineTo(16, 1 - j * 0.6);
        ctx.lineTo(22, 0);
        ctx.stroke();
      }
      break;
    }

    case "BUMPER_SAC": {
      // Translucent amber hydrostatic bladder with inner suspended pressure nuclei & wet gloss
      const squash = isFlashing ? 1.2 : 1 + Math.sin(timeSec * 6 + index) * 0.055;
      const ready = organ.cooldownTicks === 0;
      const sr = r * squash;

      const grad = ctx.createRadialGradient(0, -3, 2, 2, 0, sr);
      grad.addColorStop(0, isFlashing ? "#ffffff" : "#fef3c7");
      grad.addColorStop(0.42, "#fbbf24");
      grad.addColorStop(0.78, "#d97706");
      grad.addColorStop(1, "#78350f");

      ctx.fillStyle = grad;
      ctx.strokeStyle = ready ? "#fde68a" : "#92400e";
      ctx.lineWidth = 2.1;
      ctx.beginPath();
      ctx.arc(2, 0, sr, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Internal elastic pressure ring & buoyant bio-nodules
      ctx.strokeStyle = "rgba(255, 251, 235, 0.42)";
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.arc(2, 0, sr * 0.62, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = "rgba(254, 249, 195, 0.72)";
      ctx.beginPath();
      ctx.ellipse(-1.5, -sr * 0.34, sr * 0.36, sr * 0.16, -0.35, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case "HARPOON_TENDRIL": {
      // Coiled muscular bio-winch pod with wound sinew rings + barbed teal spearhead
      const ready = organ.cooldownTicks === 0;
      const breath = 1 + Math.sin(timeSec * 5.2 + index) * 0.04;
      const podGrad = ctx.createRadialGradient(-4, -3, 1, -2, 0, r * 0.85);
      podGrad.addColorStop(0, "#115e59");
      podGrad.addColorStop(0.7, "#134e4a");
      podGrad.addColorStop(1, "#042f2e");
      ctx.fillStyle = podGrad;
      ctx.strokeStyle = "#2dd4bf";
      ctx.lineWidth = 1.9;
      ctx.beginPath();
      ctx.arc(-2, 0, r * 0.8 * breath, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Coiled tendon spool ring inside winch pod
      ctx.strokeStyle = "rgba(94, 234, 212, 0.45)";
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.arc(-2, 0, r * 0.45, 0.4, Math.PI * 1.75);
      ctx.stroke();

      // Barbed bioluminescent harpoon head
      const headGrad = ctx.createLinearGradient(2, -7, 21, 7);
      headGrad.addColorStop(0, isFlashing ? "#ffffff" : ready ? "#99f6e4" : "#115e59");
      headGrad.addColorStop(1, isFlashing ? "#ffffff" : ready ? "#2dd4bf" : "#0f766e");
      ctx.fillStyle = headGrad;
      ctx.strokeStyle = ready ? "#ccfbf1" : "#14b8a6";
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(1, -2.8);
      ctx.lineTo(11.5, -2.8);
      ctx.lineTo(9.2, -7.4);
      ctx.lineTo(21.5, 0);
      ctx.lineTo(9.2, 7.4);
      ctx.lineTo(11.5, 2.8);
      ctx.lineTo(1, 2.8);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      break;
    }

    case "RECOIL_SPITTER": {
      // Translucent acid reservoir bulb showing glowing bubbles + ribbed organic mortar barrel
      const recoilOffset = isFlashing ? -4.8 : Math.sin(timeSec * 5 + index) * 0.6;
      ctx.translate(recoilOffset, 0);

      // Acid gland housing
      const glandGrad = ctx.createRadialGradient(-3, -3, 2, 0, 0, r * 1.05);
      glandGrad.addColorStop(0, "#4d7c0f");
      glandGrad.addColorStop(0.65, "#365314");
      glandGrad.addColorStop(1, "#1a2e05");
      ctx.fillStyle = glandGrad;
      ctx.strokeStyle = "#a3e635";
      ctx.lineWidth = 1.9;
      ctx.beginPath();
      ctx.roundRect(-9, -8.8, 20.5, 17.6, 6.5);
      ctx.fill();
      ctx.stroke();

      // Ribbed mortar collar segments
      ctx.strokeStyle = "rgba(190, 242, 100, 0.42)";
      ctx.lineWidth = 1.4;
      for (const rx of [-3, 2.5]) {
        ctx.beginPath();
        ctx.moveTo(rx, -7.2);
        ctx.lineTo(rx, 7.2);
        ctx.stroke();
      }

      // Glowing internal acid bubble & muzzle lumen
      const bubbleY = Math.sin(timeSec * 6 + index) * 2.5;
      ctx.fillStyle = "rgba(217, 249, 157, 0.72)";
      ctx.beginPath();
      ctx.arc(-4.5, bubbleY, 2.6, 0, Math.PI * 2);
      ctx.fill();

      const muzzleGrad = ctx.createRadialGradient(9.5, 0, 1, 9.5, 0, 6);
      muzzleGrad.addColorStop(0, "#ffffff");
      muzzleGrad.addColorStop(0.45, isFlashing ? "#ffffff" : "#d9f99d");
      muzzleGrad.addColorStop(1, "#65a30d");
      ctx.fillStyle = muzzleGrad;
      ctx.beginPath();
      ctx.arc(9.8, 0, 5.4, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case "GRINDER_MAW": {
      // LARGE Leviathan Maw (r: 19) — hinged crimson mandibles + gleaming ivory serrated teeth + throat glow
      const chomp =
        Math.abs(Math.sin(timeSec * (isFlashing ? 34 : 13) + index)) * 0.34;

      // Muscular crimson jaw housing (full LARGE 22px footprint)
      const jawGrad = ctx.createRadialGradient(-4, -3, 2, -2, 0, r * 1.02);
      jawGrad.addColorStop(0, "#be123c");
      jawGrad.addColorStop(0.6, "#881337");
      jawGrad.addColorStop(1, "#4c0519");
      ctx.fillStyle = jawGrad;
      ctx.strokeStyle = "#fb7185";
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(-2, 0, r * 0.96, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Glowing gullet cavity between mandibles
      const throatGlow = ctx.createRadialGradient(3, 0, 1, 3, 0, r * 0.45);
      throatGlow.addColorStop(0, "#fef08a");
      throatGlow.addColorStop(0.5, "rgba(251, 113, 133, 0.75)");
      throatGlow.addColorStop(1, "rgba(136, 19, 55, 0)");
      ctx.fillStyle = throatGlow;
      ctx.beginPath();
      ctx.arc(3, 0, r * 0.45, 0, Math.PI * 2);
      ctx.fill();

      for (const sign of [-1, 1]) {
        ctx.save();
        ctx.rotate(sign * (0.15 + chomp));

        // Outer armored crimson pincer jaw
        ctx.fillStyle = isFlashing ? "#fecdd3" : "#e11d48";
        ctx.strokeStyle = "#fda4af";
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(-2, sign * 3.5);
        ctx.quadraticCurveTo(r * 0.62, sign * (r * 0.78), r * 1.26, sign * 1.8);
        ctx.lineTo(r * 0.18, sign * 2.2);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Gleaming ivory serrated inner teeth
        ctx.fillStyle = "#f8fafc";
        for (let t = 0; t < 3; t++) {
          const tx = r * (0.34 + t * 0.25);
          ctx.beginPath();
          ctx.moveTo(tx - 2.6, sign * 2.8);
          ctx.lineTo(tx, sign * 0.2);
          ctx.lineTo(tx + 2.6, sign * 2.8);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
      }
      break;
    }

    case "VOLATILE_BLISTER": {
      // Translucent ruby plasma sac with swirling magma core & pulsing branched capillary veins
      const pulse = 1 + Math.sin(timeSec * 9.5 + index) * 0.1;
      const br = r * pulse;

      const grad = ctx.createRadialGradient(0, -2, 2, 1, 0, br);
      grad.addColorStop(0, "#fef9c3");
      grad.addColorStop(0.32, "#fb923c");
      grad.addColorStop(0.65, "#dc2626");
      grad.addColorStop(1, "#7f1d1d");

      ctx.fillStyle = grad;
      ctx.strokeStyle = "#fca5a5";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(1, 0, br, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Pulsing branched plasma veins
      ctx.strokeStyle = "rgba(254, 240, 138, 0.82)";
      ctx.lineWidth = 1.3;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(-5, -5);
      ctx.lineTo(1.5, 0);
      ctx.lineTo(8, -3.5);
      ctx.moveTo(1.5, 0);
      ctx.lineTo(5.5, 6.5);
      ctx.moveTo(1.5, 0);
      ctx.lineTo(-4.5, 4.5);
      ctx.stroke();

      // Glossy top-left wet reflection
      ctx.fillStyle = "rgba(255, 255, 255, 0.35)";
      ctx.beginPath();
      ctx.ellipse(-2.5, -br * 0.38, br * 0.3, br * 0.15, -0.4, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case "CHITIN_PLATE": {
      // LARGE Chitin Bulwark (r: 20) — overlapping layered abyssal carapace plates + riveted ridge + sheen
      const sheen = Math.sin(timeSec * 3.5 + index) * 0.15;

      // Primary heavy crescent shield plate
      const plateGrad = ctx.createLinearGradient(-4, -r, 14, r);
      if (isFlashing) {
        plateGrad.addColorStop(0, "#ffffff");
        plateGrad.addColorStop(1, "#e2e8f0");
      } else {
        plateGrad.addColorStop(0, "#64748b");
        plateGrad.addColorStop(0.45, "#475569");
        plateGrad.addColorStop(1, "#1e293b");
      }
      ctx.fillStyle = plateGrad;
      ctx.strokeStyle = isFlashing ? "#ffffff" : "#cbd5e1";
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.arc(-11, 0, r + 13, -1.0, 1.0);
      ctx.arc(-15, 0, r - 5, 0.88, -0.88, true);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Layered armor bevel ridge + subtle iridescent sheen
      ctx.strokeStyle = `rgba(226, 232, 240, ${(0.6 + sheen).toFixed(2)})`;
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.arc(-11, 0, r + 5.5, -0.76, 0.76);
      ctx.stroke();

      // Structural armor seam ribs & mineral studs
      ctx.strokeStyle = "rgba(15, 23, 42, 0.65)";
      ctx.lineWidth = 1.6;
      for (const ang of [-0.36, 0.36]) {
        const ix = -12 + Math.cos(ang) * (r + 2);
        const iy = Math.sin(ang) * (r + 2);
        const ox = -10 + Math.cos(ang) * (r + 11);
        const oy = Math.sin(ang) * (r + 11);
        ctx.beginPath();
        ctx.moveTo(ix, iy);
        ctx.lineTo(ox, oy);
        ctx.stroke();
      }
      ctx.fillStyle = isFlashing ? "#ffffff" : "#e2e8f0";
      for (const ang of [-0.52, 0, 0.52]) {
        const rx = -10 + Math.cos(ang) * (r + 6.5);
        const ry = Math.sin(ang) * (r + 6.5);
        ctx.beginPath();
        ctx.arc(rx, ry, 1.7, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }

    case "BIO_ANCHOR": {
      // Heavy Abyssal Terrain Grapnel — armored teal drum + 3-pronged articulated hook claw
      const ready = organ.cooldownTicks === 0;
      const podGrad = ctx.createRadialGradient(-3, -3, 1, -2, 0, r * 0.9);
      podGrad.addColorStop(0, "#115e59");
      podGrad.addColorStop(0.65, "#0f766e");
      podGrad.addColorStop(1, "#042f2e");
      ctx.fillStyle = podGrad;
      ctx.strokeStyle = isFlashing ? "#ffffff" : "#5eead4";
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.arc(-2, 0, r * 0.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Reinforced spool ring
      ctx.strokeStyle = "rgba(153, 246, 228, 0.5)";
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(-2, 0, r * 0.44, 0, Math.PI * 2);
      ctx.stroke();

      // Triple curved anchor grapnel flukes (+X forward)
      ctx.strokeStyle = isFlashing ? "#ffffff" : ready ? "#99f6e4" : "#2dd4bf";
      ctx.lineWidth = 2.4;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(2, 0);
      ctx.lineTo(17, 0);
      ctx.moveTo(15, 0);
      ctx.quadraticCurveTo(13, -7, 7, -8.5);
      ctx.moveTo(15, 0);
      ctx.quadraticCurveTo(13, 7, 7, 8.5);
      ctx.stroke();

      ctx.fillStyle = ready ? "#f0fdfa" : "#5eead4";
      ctx.beginPath();
      ctx.arc(17.5, 0, 2.2, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case "VOLTAIC_NODE": {
      // Kinetic Bio-Capacitor Coil — luminous indigo bulb + twin electrodes + live charge glow
      const chargeFrac = Math.max(0, Math.min(1, (organ.voltaicCharge ?? 0) / 100));
      const charged = chargeFrac >= 0.55;
      const pulse = 1 + Math.sin(timeSec * (charged ? 18 : 6) + index) * (charged ? 0.09 : 0.04);

      if (chargeFrac > 0.12) {
        const glow = ctx.createRadialGradient(0, 0, 2, 0, 0, r * (1.4 + chargeFrac * 0.9));
        glow.addColorStop(0, `rgba(199, 210, 254, ${(0.35 + chargeFrac * 0.55).toFixed(2)})`);
        glow.addColorStop(0.55, `rgba(129, 140, 248, ${(0.22 + chargeFrac * 0.3).toFixed(2)})`);
        glow.addColorStop(1, "rgba(129, 140, 248, 0)");
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(0, 0, r * (1.4 + chargeFrac * 0.9), 0, Math.PI * 2);
        ctx.fill();
      }

      // Twin arcing electrode prongs
      ctx.strokeStyle = isFlashing || charged ? "#e0e7ff" : "#94a3b8";
      ctx.lineWidth = 2.0;
      ctx.lineCap = "round";
      for (const sign of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(2, sign * (r * 0.55));
        ctx.quadraticCurveTo(r * 0.9, sign * (r * 0.82), r * 1.18, sign * (r * 0.35));
        ctx.stroke();
      }

      // Capacitor glass core bulb
      const coilGrad = ctx.createRadialGradient(-2, -2, 1, 0, 0, r * 0.92 * pulse);
      coilGrad.addColorStop(0, charged || isFlashing ? "#ffffff" : "#c7d2fe");
      coilGrad.addColorStop(0.45, "#818cf8");
      coilGrad.addColorStop(0.85, "#3730a3");
      coilGrad.addColorStop(1, "#1e1b4b");
      ctx.fillStyle = coilGrad;
      ctx.strokeStyle = charged ? "#e0e7ff" : "#818cf8";
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.86 * pulse, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Live internal charge arc ring (0..100%)
      if (chargeFrac > 0.03) {
        ctx.strokeStyle = charged ? "#ffffff" : "#c7d2fe";
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.56, -Math.PI / 2, -Math.PI / 2 + chargeFrac * Math.PI * 2);
        ctx.stroke();
      }
      break;
    }

    case "INK_VENT": {
      // Pressurized Abyssal Cuttlefish Ink Gland — bulbous violet sac + twin exhaust nozzles
      const ready = organ.cooldownTicks === 0;
      const squeeze = isFlashing ? 0.82 : 1 + Math.sin(timeSec * 5.8 + index) * 0.05;
      ctx.scale(squeeze, 1 / Math.sqrt(squeeze));

      // Twin rear-flared violet ink vent nozzles (+X outward)
      ctx.fillStyle = "#3b0764";
      ctx.strokeStyle = ready ? "#d8b4fe" : "#7e22ce";
      ctx.lineWidth = 1.5;
      for (const sign of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(2, sign * 2.5);
        ctx.lineTo(r * 1.15, sign * 6.5);
        ctx.lineTo(r * 1.15, sign * 1.5);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }

      // Bulbous ink sac reservoir
      const inkGrad = ctx.createRadialGradient(-3, -3, 1, -1, 0, r * 0.95);
      inkGrad.addColorStop(0, isFlashing ? "#f5d0fe" : "#c084fc");
      inkGrad.addColorStop(0.45, "#7e22ce");
      inkGrad.addColorStop(0.85, "#3b0764");
      inkGrad.addColorStop(1, "#1e1b4b");
      ctx.fillStyle = inkGrad;
      ctx.strokeStyle = ready ? "#e9d5ff" : "#a855f7";
      ctx.lineWidth = 1.9;
      ctx.beginPath();
      ctx.ellipse(-1, 0, r * 0.88, r * 0.78, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Glowing pressure-pore rings
      ctx.fillStyle = "rgba(233, 213, 255, 0.7)";
      ctx.beginPath();
      ctx.arc(-2, -2.5, 2.2, 0, Math.PI * 2);
      ctx.arc(2.5, 2.5, 1.7, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
  }

  ctx.globalAlpha = 1;

  // STATE 3: DAMAGED (< 45% HP) — dark jagged fracture lines + red-orange flicker glow
  if (isDamaged) {
    const flicker = 0.55 + Math.sin(timeSec * 22 + index * 2.1) * 0.45;
    ctx.strokeStyle = `rgba(251, 146, 60, ${(0.72 * flicker).toFixed(2)})`;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.92, 0, Math.PI * 2);
    ctx.stroke();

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

  // STATE 2b: Crisp expanding ready-pulse ring the moment cooldown finishes
  if (organ.readyPulseTicks > 0) {
    const t = 1 - organ.readyPulseTicks / 18;
    const pulseR = r + 2 + t * 11;
    ctx.strokeStyle = hexToRgba(spec.accentColor, (1 - t) * 0.92);
    ctx.lineWidth = 2.6 * (1 - t * 0.5);
    ctx.beginPath();
    ctx.arc(0, 0, pulseR, 0, Math.PI * 2);
    ctx.stroke();
  }

  // STATE 2c: Heavy weapon charge-glow telegraph sightline & contracting muzzle halo
  if (organ.telegraphTicks && organ.telegraphTicks > 0) {
    const maxT = Math.max(1, organ.telegraphMaxTicks ?? SIM_CONFIG.heavyWeaponTelegraphTicks);
    const prog = Math.max(0, Math.min(1, 1 - organ.telegraphTicks / maxT));
    const chargeColor =
      organ.node.organId === "HARPOON_TENDRIL" ? "#2dd4bf" : "#fb923c";

    ctx.save();
    ctx.rotate(organ.worldAngle);

    // Long luminous aiming sight-ray along muzzle (+X in organ-local space)
    const rayLen = 210 + prog * 70;
    const rayGrad = ctx.createLinearGradient(r, 0, r + rayLen, 0);
    rayGrad.addColorStop(0, hexToRgba(chargeColor, 0.72 + prog * 0.25));
    rayGrad.addColorStop(0.65, hexToRgba(chargeColor, 0.36 + prog * 0.22));
    rayGrad.addColorStop(1, hexToRgba(chargeColor, 0));

    // Soft outer beam
    ctx.strokeStyle = rayGrad;
    ctx.lineWidth = 5.5 + prog * 4;
    ctx.beginPath();
    ctx.moveTo(r, 0);
    ctx.lineTo(r + rayLen, 0);
    ctx.stroke();

    // Crisp dashed white-hot aiming core
    ctx.strokeStyle = hexToRgba("#ffffff", 0.55 + prog * 0.4);
    ctx.lineWidth = 1.8 + prog * 1.2;
    ctx.setLineDash([12, 8]);
    ctx.beginPath();
    ctx.moveTo(r + 2, 0);
    ctx.lineTo(r + rayLen * 0.92, 0);
    ctx.stroke();
    ctx.setLineDash([]);

    // Contracting outer lock-on ring + glowing muzzle core
    const haloR = r * (2.25 - prog * 1.15);
    ctx.strokeStyle = hexToRgba(chargeColor, 0.65 + prog * 0.35);
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.arc(r * 0.75, 0, haloR, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = hexToRgba("#ffffff", 0.55 + prog * 0.45);
    ctx.beginPath();
    ctx.arc(r * 0.9, 0, 3.5 + prog * 4.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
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

    if (p.kind === "HARPOON" || p.kind === "ANCHOR_HOOK") {
      const isAnchor = p.kind === "ANCHOR_HOOK";
      const owner = snapshot.creatures.find((c) => c.id === p.ownerCreatureId);
      if (owner && owner.alive) {
        const org = owner.organs.find(
          (o) => !o.severed && o.node.nodeId === p.sourceNodeId
        );
        const ox = org ? org.worldX : owner.x;
        const oy = org ? org.worldY : owner.y;
        ctx.save();
        ctx.strokeStyle = isAnchor ? "rgba(20, 184, 166, 0.34)" : "rgba(45, 212, 191, 0.28)";
        ctx.lineWidth = isAnchor ? 7 : 6;
        ctx.beginPath();
        ctx.moveTo(ox, oy);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();

        ctx.strokeStyle = isAnchor ? "rgba(153, 246, 228, 0.92)" : "rgba(94, 234, 212, 0.85)";
        ctx.lineWidth = isAnchor ? 2.5 : 2.1;
        ctx.setLineDash(isAnchor ? [8, 4] : [6, 4]);
        ctx.beginPath();
        ctx.moveTo(ox, oy);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();
        ctx.restore();
      }

      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(angle);
      if (isAnchor) {
        // Heavy 3-pronged terrain grapnel hook
        ctx.strokeStyle = "#99f6e4";
        ctx.lineWidth = 2.8;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(-6, 0);
        ctx.lineTo(13, 0);
        ctx.moveTo(10, 0);
        ctx.quadraticCurveTo(8, -8, 1, -10);
        ctx.moveTo(10, 0);
        ctx.quadraticCurveTo(8, 8, 1, 10);
        ctx.stroke();
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.arc(12.5, 0, 2.8, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = "#5eead4";
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(14.5, 0);
        ctx.lineTo(-4.5, -7);
        ctx.lineTo(-1, 0);
        ctx.lineTo(-4.5, 7);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    } else if (p.kind === "BOMB_GLOB") {
      const pulse = 1 + Math.sin(timeSec * 26 + p.id) * 0.16;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(angle);

      // Fiery wake tail
      const tailGrad = ctx.createLinearGradient(0, 0, -p.radius * 3.4, 0);
      tailGrad.addColorStop(0, "rgba(249, 115, 22, 0.65)");
      tailGrad.addColorStop(1, "rgba(239, 68, 68, 0)");
      ctx.fillStyle = tailGrad;
      ctx.beginPath();
      ctx.moveTo(0, -p.radius * 0.9);
      ctx.lineTo(-p.radius * 3.4, 0);
      ctx.lineTo(0, p.radius * 0.9);
      ctx.closePath();
      ctx.fill();

      const halo = ctx.createRadialGradient(0, 0, 2, 0, 0, p.radius * 2.2 * pulse);
      halo.addColorStop(0, "#fef9c3");
      halo.addColorStop(0.45, "#f97316");
      halo.addColorStop(1, "rgba(239, 68, 68, 0)");
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(0, 0, p.radius * 2.2 * pulse, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#fffbeb";
      ctx.beginPath();
      ctx.arc(1, 0, p.radius * 0.65, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else if (p.kind === "SIEGE_SLUG") {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(angle);

      // Hydrodynamic shock cone wake
      ctx.strokeStyle = "rgba(190, 242, 100, 0.48)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-12, -11);
      ctx.lineTo(18, 0);
      ctx.lineTo(-12, 11);
      ctx.stroke();

      const slugGrad = ctx.createLinearGradient(-12, 0, 17, 0);
      slugGrad.addColorStop(0, "#4d7c0f");
      slugGrad.addColorStop(0.55, "#bef264");
      slugGrad.addColorStop(1, "#ffffff");
      ctx.fillStyle = slugGrad;
      ctx.strokeStyle = "#ecfccb";
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(17, 0);
      ctx.lineTo(-8, -7.2);
      ctx.lineTo(-12, 0);
      ctx.lineTo(-8, 7.2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    } else {
      // Dripping luminous ACID_GLOB
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(angle);

      const trailGrad = ctx.createLinearGradient(0, 0, -p.radius * 3.0, 0);
      trailGrad.addColorStop(0, "rgba(163, 230, 53, 0.55)");
      trailGrad.addColorStop(1, "rgba(101, 163, 13, 0)");
      ctx.fillStyle = trailGrad;
      ctx.beginPath();
      ctx.moveTo(0, -p.radius * 0.72);
      ctx.lineTo(-p.radius * 3.0, 0);
      ctx.lineTo(0, p.radius * 0.72);
      ctx.closePath();
      ctx.fill();

      const grad = ctx.createRadialGradient(2.5, -1, 1, 0, 0, p.radius * 1.45);
      grad.addColorStop(0, "#ffffff");
      grad.addColorStop(0.35, "#d9f99d");
      grad.addColorStop(0.7, "#84cc16");
      grad.addColorStop(1, "rgba(101, 163, 13, 0)");

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(0, 0, p.radius * 1.55, p.radius * 0.96, 0, 0, Math.PI * 2);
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
  timeSec: number,
  localCreatureId?: number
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
    const isLocal = localCreatureId !== undefined ? c.id === localCreatureId : c.isPlayer;
    if (!c.alive || isLocal || c.isClone) continue;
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
  let maxReach: number = plan.hasArticulatedTail
    ? Math.max(plan.radius, (plan.tailOffset ?? 44) + (plan.tailRadius ?? 20) + 12)
    : plan.radius;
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
      voltaicCharge: node.organId === "VOLTAIC_NODE" ? 65 : 0,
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
    activeSynergies: computeActiveSynergies(blueprint.organs, planId),
    chainReactionCooldownTicks: 0,
    mitosisCooldownTicks: 0,
    vampirismSurgeTicks: 0,
    superchargeTicks: 0,
    apexSurgeTicks: 0,
    recentBlastHitTicks: 0,
    turnStaggerTicks: 0,
    slipstreamTicks: 0,
    hydroDisruptTicks: 0,
    drifterRegrowTimerTicks: 0,
    tailAngleOffset: 0,
    tailAngularVelocity: 0,
    tailWorldX: plan.hasArticulatedTail ? -(plan.tailOffset ?? 44) : 0,
    tailWorldY: 0,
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
