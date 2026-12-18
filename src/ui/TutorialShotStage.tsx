import React, { useEffect, useRef } from "react";
import { SIM_CONFIG } from "../config.ts";
import { ArenaSimulation } from "../sim/engine.ts";
import { BOT_ARCHETYPES } from "../sim/botAI.ts";
import { LAB_PRESETS } from "../sim/labPresets.ts";
import { ParticlePool } from "../render/particles.ts";
import { renderArenaSnapshot } from "../render/canvasRenderer.ts";
import type { ControlInput, CreatureBlueprint } from "../sim/types.ts";

export type TutorialShotId =
  | "slipstream"
  | "armor-crack"
  | "melee-whip"
  | "telegraph"
  | "billiard-mine"
  | "maps-sudden-death"
  | "core-hulls"
  | "bio-anchor"
  | "voltaic-ink";

function findPreset(id: string): CreatureBlueprint {
  const fromLab = LAB_PRESETS.find((p) => p.bp.id === id);
  if (fromLab) return fromLab.bp;
  const fromBot = BOT_ARCHETYPES.find((b) => b.blueprint.id === id);
  if (fromBot) return fromBot.blueprint;
  return BOT_ARCHETYPES[0].blueprint;
}

function makeInput(overrides: Partial<ControlInput> = {}): ControlInput {
  return {
    moveX: 0,
    moveY: 0,
    throttle: 0,
    turn: 0,
    boost: false,
    firePrimary: false,
    scheme: "MOUSE_AIM",
    ...overrides,
  };
}

function aimAt(x: number, y: number, ang: number): Partial<ControlInput> {
  return {
    aimWorldX: x + Math.cos(ang) * 400,
    aimWorldY: y + Math.sin(ang) * 400,
    hasAimTarget: true,
  };
}

function renderTutorialScene(
  ctx: CanvasRenderingContext2D,
  scene: TutorialShotId,
  width: number,
  height: number
): void {
  const particles = new ParticlePool();

  if (scene === "slipstream") {
    const kiter = findPreset("bot-rocket-squid");
    const chaser = findPreset("bot-scorpion-whip");
    const sim = new ArenaSimulation(
      [
        { blueprint: kiter, isPlayer: false, x: -210, y: 20, angle: -0.08, vx: 320, vy: -20 },
        { blueprint: chaser, isPlayer: true, x: -370, y: 38, angle: -0.06, vx: 290, vy: -15 },
      ],
      { seed: 9101, mapId: "OPEN_ABYSS", enableArenaToys: false, enableBlooms: false }
    );
    const idKiter = sim.creatures[0].id;
    const idChaser = sim.creatures[1].id;
    for (let t = 0; t < 44; t++) {
      const c0 = sim.creatures[0];
      const c1 = sim.creatures[1];
      const snap = sim.step({
        [idKiter]: makeInput({
          moveX: 1,
          moveY: -0.18 * Math.sin(t * 0.08),
          throttle: 1,
          boost: t < 18,
          ...aimAt(c0.x, c0.y, -0.1),
        }),
        [idChaser]: makeInput({
          moveX: 1,
          moveY: -0.12 * Math.sin(t * 0.08),
          throttle: 1,
          boost: false,
          ...aimAt(c1.x, c1.y, -0.06),
        }),
      });
      particles.ingestSnapshot(snap, idChaser);
      particles.update(SIM_CONFIG.dt);
    }
    const snap = sim.getSnapshot();
    const midX = (snap.creatures[0].x + snap.creatures[1].x) * 0.5 - 35;
    const midY = (snap.creatures[0].y + snap.creatures[1].y) * 0.5;
    renderArenaSnapshot(ctx, snap, particles, {
      width,
      height,
      timeSec: 1.4,
      showCallouts: true,
      localCreatureId: idChaser,
      camera: { x: midX, y: midY, zoom: 2.35 },
    });
    return;
  }

  if (scene === "armor-crack") {
    const maw = findPreset("player-abyssal-maw");
    const tank = findPreset("bot-manta-juggernaut");
    const sim = new ArenaSimulation(
      [
        { blueprint: maw, isPlayer: true, x: -165, y: 0, angle: 0, vx: 420, vy: 0 },
        { blueprint: tank, isPlayer: false, x: 45, y: 0, angle: Math.PI, vx: -40, vy: 0 },
      ],
      { seed: 9102, mapId: "OPEN_ABYSS", enableArenaToys: false, enableBlooms: false }
    );
    const idMaw = sim.creatures[0].id;
    const idTank = sim.creatures[1].id;
    for (let t = 0; t < 38; t++) {
      const c0 = sim.creatures[0];
      const c1 = sim.creatures[1];
      const snap = sim.step({
        [idMaw]: makeInput({ moveX: 1, throttle: 1, boost: true, ...aimAt(c0.x, c0.y, 0) }),
        [idTank]: makeInput({ moveX: -0.3, throttle: 0.3, ...aimAt(c1.x, c1.y, Math.PI) }),
      });
      particles.ingestSnapshot(snap, idMaw);
      particles.update(SIM_CONFIG.dt);
      if (snap.creatures[1].turnStaggerTicks > 0 && t >= 10) {
        for (let k = 0; k < 3; k++) {
          const s2 = sim.step({ [idMaw]: makeInput(), [idTank]: makeInput() });
          particles.ingestSnapshot(s2, idMaw);
          particles.update(SIM_CONFIG.dt);
        }
        break;
      }
    }
    const snap = sim.getSnapshot();
    if (snap.creatures[1].turnStaggerTicks <= 0) {
      snap.creatures[1].turnStaggerTicks = SIM_CONFIG.chitinCrackTurnStaggerTicks;
    }
    const midX = (snap.creatures[0].x + snap.creatures[1].x) * 0.5;
    const midY = (snap.creatures[0].y + snap.creatures[1].y) * 0.5;
    renderArenaSnapshot(ctx, snap, particles, {
      width,
      height,
      timeSec: 0.9,
      showCallouts: true,
      localCreatureId: idMaw,
      camera: { x: midX, y: midY, zoom: 2.6 },
    });
    return;
  }

  if (scene === "melee-whip") {
    const whip = findPreset("bot-scorpion-whip");
    const target = findPreset("player-manta");
    const sim = new ArenaSimulation(
      [
        { blueprint: whip, isPlayer: true, x: -92, y: 18, angle: -0.9, vx: 180, vy: -30, angularVelocity: 5.8 },
        { blueprint: target, isPlayer: false, x: 52, y: -12, angle: Math.PI, vx: -60, vy: 10 },
      ],
      { seed: 9103, mapId: "OPEN_ABYSS", enableArenaToys: false, enableBlooms: false }
    );
    const idWhip = sim.creatures[0].id;
    const idTarget = sim.creatures[1].id;
    for (let t = 0; t < 26; t++) {
      const c0 = sim.creatures[0];
      const c1 = sim.creatures[1];
      const snap = sim.step({
        [idWhip]: makeInput({
          moveX: 0.7,
          moveY: -0.2,
          throttle: 1,
          boost: t < 12,
          ...aimAt(c0.x, c0.y, 1.55),
        }),
        [idTarget]: makeInput({ moveX: -0.3, throttle: 0.2, ...aimAt(c1.x, c1.y, Math.PI) }),
      });
      particles.ingestSnapshot(snap, idWhip);
      particles.update(SIM_CONFIG.dt);
      if (snap.cues.some((c) => c.kind === "MELEE_CRIT" || c.kind === "SPIKE_HIT")) {
        for (let k = 0; k < 2; k++) {
          const s2 = sim.step({ [idWhip]: makeInput(), [idTarget]: makeInput() });
          particles.ingestSnapshot(s2, idWhip);
          particles.update(SIM_CONFIG.dt);
        }
        break;
      }
    }
    const snap = sim.getSnapshot();
    const midX = (snap.creatures[0].x + snap.creatures[1].x) * 0.5;
    const midY = (snap.creatures[0].y + snap.creatures[1].y) * 0.5;
    renderArenaSnapshot(ctx, snap, particles, {
      width,
      height,
      timeSec: 1.1,
      showCallouts: true,
      localCreatureId: idWhip,
      camera: { x: midX, y: midY, zoom: 2.65 },
    });
    return;
  }

  if (scene === "telegraph") {
    const mortar = findPreset("player-siege-mortar");
    const angler = findPreset("bot-abyssal-angler");
    const sim = new ArenaSimulation(
      [
        { blueprint: mortar, isPlayer: false, x: -165, y: -25, angle: 0.12 },
        { blueprint: angler, isPlayer: true, x: 165, y: 25, angle: Math.PI + 0.12 },
      ],
      { seed: 9104, mapId: "OPEN_ABYSS", enableArenaToys: false, enableBlooms: false }
    );
    const idMortar = sim.creatures[0].id;
    const idAngler = sim.creatures[1].id;
    const chargeSteps = Math.max(2, Math.floor(SIM_CONFIG.heavyWeaponTelegraphTicks * 0.65));
    for (let t = 0; t < chargeSteps; t++) {
      const c0 = sim.creatures[0];
      const c1 = sim.creatures[1];
      const snap = sim.step({
        [idMortar]: makeInput({ firePrimary: t === 0, ...aimAt(c0.x, c0.y, 0.12) }),
        [idAngler]: makeInput({ firePrimary: t === 0, ...aimAt(c1.x, c1.y, Math.PI + 0.12) }),
      });
      particles.ingestSnapshot(snap, idAngler);
      particles.update(SIM_CONFIG.dt);
    }
    const snap = sim.getSnapshot();
    renderArenaSnapshot(ctx, snap, particles, {
      width,
      height,
      timeSec: 0.8,
      showCallouts: true,
      localCreatureId: idAngler,
      camera: { x: 0, y: 0, zoom: 2.1 },
    });
    return;
  }

  if (scene === "billiard-mine") {
    const ram = findPreset("player-pinball-ram");
    const rival = findPreset("bot-rocket-squid");
    const sim = new ArenaSimulation(
      [
        { blueprint: ram, isPlayer: true, x: -175, y: 0, angle: 0, vx: 215, vy: 0 },
        { blueprint: rival, isPlayer: false, x: 205, y: -12, angle: Math.PI, vx: -15, vy: 0 },
      ],
      { seed: 9105, mapId: "REEF_CLUSTER", enableArenaToys: true, enableBlooms: false }
    );
    const mine = sim.arenaToys.find((t) => t.kind === "SPORE_MINE");
    if (mine) {
      mine.x = -55;
      mine.y = 0;
      mine.vx = 0;
      mine.vy = 0;
      mine.disabledTicks = 0;
    }
    const idRam = sim.creatures[0].id;
    const idRival = sim.creatures[1].id;
    for (let t = 0; t < 26; t++) {
      const c0 = sim.creatures[0];
      const c1 = sim.creatures[1];
      const snap = sim.step({
        [idRam]: makeInput({ moveX: 0.5, throttle: 0.4, ...aimAt(c0.x, c0.y, 0) }),
        [idRival]: makeInput({ ...aimAt(c1.x, c1.y, Math.PI) }),
      });
      particles.ingestSnapshot(snap, idRam);
      particles.update(SIM_CONFIG.dt);
      const liveMine = snap.arenaToys.find((x) => x.kind === "SPORE_MINE");
      if (liveMine && (liveMine.armedTicks ?? 0) > 0 && liveMine.x > 10) {
        break;
      }
    }
    const snap = sim.getSnapshot();
    renderArenaSnapshot(ctx, snap, particles, {
      width,
      height,
      timeSec: 1.2,
      showCallouts: true,
      localCreatureId: idRam,
      camera: { x: 20, y: 0, zoom: 2.0 },
    });
    return;
  }

  if (scene === "core-hulls") {
    const naut = findPreset("player-nautilus-bastion");
    const siphon = findPreset("player-volt-siphon");
    const sim = new ArenaSimulation(
      [
        { blueprint: naut, isPlayer: true, x: -120, y: 12, angle: 0.25, vx: 110, vy: 20 },
        { blueprint: siphon, isPlayer: false, x: 115, y: -12, angle: Math.PI + 0.65, vx: -160, vy: 55, angularVelocity: 4.5 },
      ],
      { seed: 9107, mapId: "OPEN_ABYSS", enableArenaToys: false, enableBlooms: false }
    );
    const id0 = sim.creatures[0].id;
    const id1 = sim.creatures[1].id;
    for (let t = 0; t < 28; t++) {
      const c0 = sim.creatures[0];
      const c1 = sim.creatures[1];
      const snap = sim.step({
        [id0]: makeInput({ moveX: 0.5, moveY: 0.2, throttle: 0.6, ...aimAt(c0.x, c0.y, 0.35) }),
        [id1]: makeInput({ moveX: -0.8, moveY: 0.5, throttle: 1, boost: t < 12, ...aimAt(c1.x, c1.y, -1.2) }),
      });
      particles.ingestSnapshot(snap, id0);
      particles.update(SIM_CONFIG.dt);
    }
    const snap = sim.getSnapshot();
    const midX = (snap.creatures[0].x + snap.creatures[1].x) * 0.5;
    const midY = (snap.creatures[0].y + snap.creatures[1].y) * 0.5;
    renderArenaSnapshot(ctx, snap, particles, {
      width,
      height,
      timeSec: 1.5,
      showCallouts: true,
      localCreatureId: id0,
      camera: { x: midX, y: midY, zoom: 2.3 },
    });
    return;
  }

  if (scene === "bio-anchor") {
    const swinger = findPreset("player-reef-swinger");
    const rival = findPreset("bot-manta-juggernaut");
    const sim = new ArenaSimulation(
      [
        { blueprint: swinger, isPlayer: true, x: -135, y: 65, angle: -0.45, vx: 210, vy: -90 },
        { blueprint: rival, isPlayer: false, x: 145, y: 20, angle: Math.PI, vx: -60, vy: 10 },
      ],
      { seed: 9108, mapId: "OPEN_ABYSS", enableArenaToys: false, enableBlooms: false }
    );
    sim.addArenaToy("REEF_ROCK", -15, -55);
    const id0 = sim.creatures[0].id;
    const id1 = sim.creatures[1].id;
    for (let t = 0; t < 34; t++) {
      const c0 = sim.creatures[0];
      const c1 = sim.creatures[1];
      const aimToRock = Math.atan2(-55 - c0.y, -15 - c0.x);
      const snap = sim.step({
        [id0]: makeInput({
          moveX: 0.9,
          moveY: 0.25,
          throttle: 1,
          firePrimary: t < 8,
          ...aimAt(c0.x, c0.y, t < 8 ? aimToRock : 0.1),
        }),
        [id1]: makeInput({ moveX: -0.4, throttle: 0.4, ...aimAt(c1.x, c1.y, Math.PI) }),
      });
      particles.ingestSnapshot(snap, id0);
      particles.update(SIM_CONFIG.dt);
    }
    const snap = sim.getSnapshot();
    renderArenaSnapshot(ctx, snap, particles, {
      width,
      height,
      timeSec: 1.3,
      showCallouts: true,
      localCreatureId: id0,
      camera: { x: 10, y: -5, zoom: 2.0 },
    });
    return;
  }

  if (scene === "voltaic-ink") {
    const inkmaw = findPreset("player-abyssal-inkmaw");
    const volt = findPreset("player-volt-siphon");
    const sim = new ArenaSimulation(
      [
        { blueprint: inkmaw, isPlayer: true, x: -95, y: 15, angle: 0.1, vx: 150, vy: -20 },
        { blueprint: volt, isPlayer: false, x: 110, y: -15, angle: Math.PI + 0.15, vx: -170, vy: 45, angularVelocity: 4.2 },
      ],
      { seed: 9109, mapId: "OPEN_ABYSS", enableArenaToys: false, enableBlooms: false }
    );
    // Pre-charge Voltaic Nodes so an electric arc discharges crisply for the shot
    for (const org of sim.creatures[1].organs) {
      if (org.node.organId === "VOLTAIC_NODE") {
        org.voltaicCharge = 92;
      }
    }
    const id0 = sim.creatures[0].id;
    const id1 = sim.creatures[1].id;
    for (let t = 0; t < 24; t++) {
      const c0 = sim.creatures[0];
      const c1 = sim.creatures[1];
      const snap = sim.step({
        [id0]: makeInput({ moveX: 0.7, throttle: 0.9, firePrimary: t === 1, ...aimAt(c0.x, c0.y, 0) }),
        [id1]: makeInput({ moveX: -0.7, moveY: 0.3, throttle: 0.9, firePrimary: t >= 12 && t <= 16, ...aimAt(c1.x, c1.y, Math.PI) }),
      });
      particles.ingestSnapshot(snap, id0);
      particles.update(SIM_CONFIG.dt);
    }
    const snap = sim.getSnapshot();
    const midX = (snap.creatures[0].x + snap.creatures[1].x) * 0.5;
    const midY = (snap.creatures[0].y + snap.creatures[1].y) * 0.5;
    renderArenaSnapshot(ctx, snap, particles, {
      width,
      height,
      timeSec: 1.6,
      showCallouts: true,
      localCreatureId: id0,
      camera: { x: midX, y: midY, zoom: 2.1 },
    });
    return;
  }

  // scene === "maps-sudden-death"
  const a = findPreset("bot-scorpion-whip");
  const b = findPreset("bot-manta-juggernaut");
  const sim = new ArenaSimulation(
    [
      { blueprint: a, isPlayer: true, x: -240, y: -90, angle: 0.35, vx: 180, vy: 40 },
      { blueprint: b, isPlayer: false, x: 230, y: 110, angle: Math.PI + 0.4, vx: -120, vy: -30 },
    ],
    { seed: 9106, mapId: "VOLCANIC_CALDERA", enableArenaToys: true, enableBlooms: true }
  );
  sim.tick = SIM_CONFIG.suddenDeathStartTick + 12 * 60;
  sim.suddenDeathActive = true;
  sim.currentStartRadius = 610;
  for (let t = 0; t < 18; t++) {
    const c0 = sim.creatures[0];
    const c1 = sim.creatures[1];
    const snap = sim.step({
      [c0.id]: makeInput({ moveX: 0.8, moveY: 0.3, throttle: 0.8, ...aimAt(c0.x, c0.y, 0.35) }),
      [c1.id]: makeInput({ moveX: -0.7, moveY: -0.3, throttle: 0.7, ...aimAt(c1.x, c1.y, Math.PI + 0.4) }),
    });
    particles.ingestSnapshot(snap, c0.id);
    particles.update(SIM_CONFIG.dt);
  }
  const snap = sim.getSnapshot();
  renderArenaSnapshot(ctx, snap, particles, {
    width,
    height,
    timeSec: 2.1,
    showCallouts: true,
    localCreatureId: sim.creatures[0].id,
    camera: { x: 0, y: 0, zoom: 0.76 },
  });
}

export const TutorialShotCanvas: React.FC<{
  scene: TutorialShotId;
  className?: string;
}> = ({ scene, className }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const width = 960;
    const height = 540;
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    renderTutorialScene(ctx, scene, width, height);
    canvas.dataset.ready = "true";
  }, [scene]);

  return (
    <canvas
      ref={canvasRef}
      width={960}
      height={540}
      className={className ?? "w-full h-full object-cover block"}
    />
  );
};

export const TutorialShotStage: React.FC<{ scene: TutorialShotId }> = ({ scene }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const width = 960;
    const height = 540;
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    renderTutorialScene(ctx, scene, width, height);
    canvas.dataset.ready = "true";
  }, [scene]);

  return (
    <div className="w-screen h-screen bg-[#060e16] flex items-center justify-center overflow-hidden">
      <canvas
        ref={canvasRef}
        id="tutorial-shot-canvas"
        width={960}
        height={540}
        style={{ width: 960, height: 540 }}
      />
    </div>
  );
};
