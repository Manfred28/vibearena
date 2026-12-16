import { CONFIG } from '../config.ts';
import type { ChassisId, FactionId, UnitEntity } from '../sim/types.ts';

export type UnitAssetKey = ChassisId | 'MINION';

export interface FactionUnitIdentity {
  title: string;
  roleTag: string;
  visualBrief: string;
  accentHex: string;
}

export const FACTION_UNIT_CATALOG: Record<FactionId, Record<UnitAssetKey, FactionUnitIdentity>> = {
  NEUTRAL: {
    VANGUARD: {
      title: 'Iron Bastion',
      roleTag: 'Vanguard',
      visualBrief: 'Forged gunmetal pauldrons and gilded steel tower shield.',
      accentHex: '#f59e0b',
    },
    SKIRMISHER: {
      title: 'Daggerblade',
      roleTag: 'Skirmisher',
      visualBrief: 'Cloaked twin-blade flanker wielding swept silver daggers.',
      accentHex: '#e2e8f0',
    },
    ARCANIST: {
      title: 'Runesmith',
      roleTag: 'Arcanist',
      visualBrief: 'Arcane battlemage with spinning brass astrolabe and golden crystal.',
      accentHex: '#fbbf24',
    },
    MINION: {
      title: 'Squire Blade',
      roleTag: 'Minion',
      visualBrief: 'Riveted iron vanguard dart construct.',
      accentHex: '#cbd5e1',
    },
  },
  FLESH_WEAVERS: {
    VANGUARD: {
      title: 'Carapace Juggernaut',
      roleTag: 'Vanguard',
      visualBrief: 'Segmented chitin plates, pulsing venom sacs, and serrated bone shield.',
      accentHex: '#84cc16',
    },
    SKIRMISHER: {
      title: 'Stalker Mantis',
      roleTag: 'Skirmisher',
      visualBrief: 'Bio-raptor flanker armed with hooked bioluminescent scythe claws.',
      accentHex: '#a3e635',
    },
    ARCANIST: {
      title: 'Bile Splicer',
      roleTag: 'Arcanist',
      visualBrief: 'Mutagenic alchemist carrying glowing chartreuse venom flasks.',
      accentHex: '#bef264',
    },
    MINION: {
      title: 'Broodling',
      roleTag: 'Minion',
      visualBrief: 'Chitinous mandibled crawler with glowing spore sac.',
      accentHex: '#84cc16',
    },
  },
  BARROW_COURT: {
    VANGUARD: {
      title: 'Bone Warden',
      roleTag: 'Vanguard',
      visualBrief: 'Horned skull-helm knight behind a runed obsidian gravestone shield.',
      accentHex: '#a855f7',
    },
    SKIRMISHER: {
      title: 'Wraith Reaver',
      roleTag: 'Skirmisher',
      visualBrief: 'Tattered spectral shade sweeping twin curved violet phantom scythes.',
      accentHex: '#c084fc',
    },
    ARCANIST: {
      title: 'Lich Prelate',
      roleTag: 'Arcanist',
      visualBrief: 'Undead necromancer ringed by orbiting bone shards and soul crystal.',
      accentHex: '#d8b4fe',
    },
    MINION: {
      title: 'Ghoul Shade',
      roleTag: 'Minion',
      visualBrief: 'Skeletal spectral dart with burning violet eye pips.',
      accentHex: '#c4b5fd',
    },
  },
  CLOCKWORK_GUILD: {
    VANGUARD: {
      title: 'Aegis Automaton',
      roleTag: 'Vanguard',
      visualBrief: 'Riveted brass boiler golem with spinning back-gear and arc shield wall.',
      accentHex: '#38bdf8',
    },
    SKIRMISHER: {
      title: 'Gyro-Strider',
      roleTag: 'Skirmisher',
      visualBrief: 'Precision copper automaton mounted with twin spinning buzz-saw blades.',
      accentHex: '#f59e0b',
    },
    ARCANIST: {
      title: 'Tesla Coilwright',
      roleTag: 'Arcanist',
      visualBrief: 'Octagonal brass turret mage channeling crackling dual cyan coils.',
      accentHex: '#38bdf8',
    },
    MINION: {
      title: 'Spark Drone',
      roleTag: 'Minion',
      visualBrief: 'Wind-up brass pinion-winged spark beetle.',
      accentHex: '#7dd3fc',
    },
  },
};

export function getFactionUnitMeta(
  faction: FactionId | undefined,
  key: UnitAssetKey,
): FactionUnitIdentity {
  const f = faction ?? 'NEUTRAL';
  return FACTION_UNIT_CATALOG[f]?.[key] ?? FACTION_UNIT_CATALOG.NEUTRAL[key];
}

function drawGear(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  innerR: number,
  outerR: number,
  teeth: number,
  rot: number,
): void {
  ctx.beginPath();
  const step = (Math.PI * 2) / (teeth * 2);
  for (let i = 0; i < teeth * 2; i++) {
    const a = rot + i * step;
    const rad = i % 2 === 0 ? outerR : innerR;
    const px = x + Math.cos(a) * rad;
    const py = y + Math.sin(a) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function drawOctagon(ctx: CanvasRenderingContext2D, r: number): void {
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4 + Math.PI / 8;
    const px = Math.cos(a) * r;
    const py = Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function drawShieldArc(
  ctx: CanvasRenderingContext2D,
  r: number,
  faction: FactionId,
  blockFlash: boolean,
): void {
  const halfArc = CONFIG.chassis.VANGUARD.frontShieldArcRad * 0.5;

  if (blockFlash) {
    ctx.beginPath();
    ctx.arc(0, 0, r + 3.4, -halfArc - 0.09, halfArc + 0.09);
    ctx.strokeStyle = 'rgba(103, 232, 249, 0.72)';
    ctx.lineWidth = 10.5;
    ctx.lineCap = 'round';
    ctx.stroke();
  }

  if (faction === 'FLESH_WEAVERS') {
    // Serrated bone-chitin living bulwark
    ctx.beginPath();
    ctx.arc(0, 0, r + 3.0, -halfArc, halfArc);
    ctx.strokeStyle = blockFlash ? '#fde047' : '#d6d3c1';
    ctx.lineWidth = blockFlash ? 6.4 : 5.2;
    ctx.lineCap = 'round';
    ctx.stroke();

    // Jagged bone spikes along outer shield rim
    ctx.fillStyle = blockFlash ? '#fef08a' : '#a3e635';
    for (let i = -2; i <= 2; i++) {
      const a = (i / 2.2) * halfArc;
      const bx = Math.cos(a) * (r + 4.5);
      const by = Math.sin(a) * (r + 4.5);
      const tx = Math.cos(a) * (r + 8.5);
      const ty = Math.sin(a) * (r + 8.5);
      const px = -Math.sin(a) * 2.1;
      const py = Math.cos(a) * 2.1;
      ctx.beginPath();
      ctx.moveTo(bx + px, by + py);
      ctx.lineTo(tx, ty);
      ctx.lineTo(bx - px, by - py);
      ctx.closePath();
      ctx.fill();
    }
  } else if (faction === 'BARROW_COURT') {
    // Runed obsidian gravestone shield with glowing amethyst glyphs
    ctx.beginPath();
    ctx.arc(0, 0, r + 3.1, -halfArc, halfArc);
    ctx.strokeStyle = blockFlash ? '#fde047' : '#4c3a6e';
    ctx.lineWidth = blockFlash ? 6.6 : 6.0;
    ctx.lineCap = 'butt';
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(0, 0, r + 3.1, -halfArc * 0.82, halfArc * 0.82);
    ctx.strokeStyle = blockFlash ? '#ffffff' : '#d8b4fe';
    ctx.lineWidth = 2.0;
    ctx.setLineDash([4, 3]);
    ctx.stroke();
    ctx.setLineDash([]);
  } else if (faction === 'CLOCKWORK_GUILD') {
    // Copper-trimmed arc-capacitor shield wall with glowing cyan core strip
    ctx.beginPath();
    ctx.arc(0, 0, r + 3.2, -halfArc, halfArc);
    ctx.strokeStyle = blockFlash ? '#fde047' : '#d97706';
    ctx.lineWidth = blockFlash ? 6.8 : 5.8;
    ctx.lineCap = 'butt';
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(0, 0, r + 3.2, -halfArc * 0.86, halfArc * 0.86);
    ctx.strokeStyle = blockFlash ? '#ffffff' : '#7dd3fc';
    ctx.lineWidth = 2.1;
    ctx.stroke();

    // Brass rivets on shield ends
    for (const endA of [-halfArc * 0.9, 0, halfArc * 0.9]) {
      ctx.beginPath();
      ctx.arc(Math.cos(endA) * (r + 3.2), Math.sin(endA) * (r + 3.2), 1.6, 0, Math.PI * 2);
      ctx.fillStyle = '#fef3c7';
      ctx.fill();
    }
  } else {
    // Iron Covenant gilded steel tower shield with central golden boss
    ctx.beginPath();
    ctx.arc(0, 0, r + 2.9, -halfArc, halfArc);
    ctx.strokeStyle = blockFlash ? '#fde047' : '#e2e8f0';
    ctx.lineWidth = blockFlash ? 6.4 : 5.2;
    ctx.lineCap = 'round';
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(0, 0, r + 2.9, -halfArc * 0.72, halfArc * 0.72);
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(r + 2.9, 0, 2.5, 0, Math.PI * 2);
    ctx.fillStyle = '#fbbf24';
    ctx.fill();
  }
}

function drawMinionByFaction(
  ctx: CanvasRenderingContext2D,
  r: number,
  faction: FactionId,
  fillColor: string,
  volatile: boolean,
  tick: number,
): void {
  const rim = volatile ? '#fbbf24' : '#0b0e14';
  const rimWidth = volatile ? 2.1 : 1.5;

  if (faction === 'FLESH_WEAVERS') {
    // Broodling: chitin body + twin mandibles + pulsing spore sac
    ctx.beginPath();
    ctx.ellipse(-r * 0.1, 0, r * 0.92, r * 0.68, 0, 0, Math.PI * 2);
    ctx.fillStyle = fillColor;
    ctx.fill();
    ctx.strokeStyle = rim;
    ctx.lineWidth = rimWidth;
    ctx.stroke();

    // Mandibles
    ctx.beginPath();
    ctx.moveTo(r * 0.65, -r * 0.35);
    ctx.quadraticCurveTo(r * 1.25, -r * 0.45, r * 1.2, -r * 0.08);
    ctx.moveTo(r * 0.65, r * 0.35);
    ctx.quadraticCurveTo(r * 1.25, r * 0.45, r * 1.2, r * 0.08);
    ctx.strokeStyle = '#bef264';
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // Pulsing spore sac
    const pulse = 0.82 + Math.sin(tick * 0.18) * 0.18;
    ctx.beginPath();
    ctx.arc(-r * 0.35, 0, r * 0.34 * pulse, 0, Math.PI * 2);
    ctx.fillStyle = volatile ? '#fef08a' : '#a3e635';
    ctx.fill();
  } else if (faction === 'BARROW_COURT') {
    // Ghoul Shade: jagged spectral dart + twin glowing violet eye pips
    ctx.beginPath();
    ctx.moveTo(r * 1.32, 0);
    ctx.lineTo(-r * 0.35, -r * 0.92);
    ctx.lineTo(-r * 0.95, -r * 0.5);
    ctx.lineTo(-r * 0.52, 0);
    ctx.lineTo(-r * 0.95, r * 0.5);
    ctx.lineTo(-r * 0.35, r * 0.92);
    ctx.closePath();
    ctx.fillStyle = fillColor;
    ctx.fill();
    ctx.strokeStyle = volatile ? '#fbbf24' : '#c4b5fd';
    ctx.lineWidth = rimWidth;
    ctx.stroke();

    ctx.fillStyle = volatile ? '#fef08a' : '#f3e8ff';
    ctx.beginPath();
    ctx.arc(r * 0.42, -r * 0.22, 1.4, 0, Math.PI * 2);
    ctx.arc(r * 0.42, r * 0.22, 1.4, 0, Math.PI * 2);
    ctx.fill();
  } else if (faction === 'CLOCKWORK_GUILD') {
    // Spark Drone: brass octagon + twin wing pinions + glowing cyan lens
    drawOctagon(ctx, r * 0.85);
    ctx.fillStyle = fillColor;
    ctx.fill();
    ctx.strokeStyle = volatile ? '#fbbf24' : '#d97706';
    ctx.lineWidth = rimWidth;
    ctx.stroke();

    // Brass wing fins
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.8);
    ctx.lineTo(-r * 0.75, -r * 1.15);
    ctx.lineTo(-r * 0.55, -r * 0.45);
    ctx.moveTo(0, r * 0.8);
    ctx.lineTo(-r * 0.75, r * 1.15);
    ctx.lineTo(-r * 0.55, r * 0.45);
    ctx.fillStyle = '#b45309';
    ctx.fill();

    ctx.beginPath();
    ctx.arc(r * 0.22, 0, r * 0.32, 0, Math.PI * 2);
    ctx.fillStyle = volatile ? '#fef08a' : '#7dd3fc';
    ctx.fill();
  } else {
    // Iron Covenant Squire Blade
    ctx.beginPath();
    ctx.moveTo(r * 1.28, 0);
    ctx.lineTo(-r * 0.9, -r * 0.86);
    ctx.lineTo(-r * 0.44, 0);
    ctx.lineTo(-r * 0.9, r * 0.86);
    ctx.closePath();
    ctx.fillStyle = fillColor;
    ctx.fill();
    ctx.strokeStyle = rim;
    ctx.lineWidth = rimWidth;
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(r * 0.85, 0);
    ctx.lineTo(-r * 0.25, 0);
    ctx.strokeStyle = volatile ? '#fef08a' : '#fbbf24';
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }
}

function drawVanguardByFaction(
  ctx: CanvasRenderingContext2D,
  r: number,
  faction: FactionId,
  fillColor: string,
  strokeColor: string,
  isRisen: boolean,
  blockFlash: boolean,
  tick: number,
): void {
  if (faction === 'FLESH_WEAVERS') {
    // Carapace Juggernaut: organic segmented chitin plates + pulsing bio-acid sacs
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fillStyle = fillColor;
    ctx.fill();
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = isRisen ? 2.8 : 2.4;
    ctx.stroke();

    // Segmented chitin shell arcs
    ctx.beginPath();
    ctx.arc(-r * 0.2, 0, r * 0.72, -Math.PI * 0.7, Math.PI * 0.7);
    ctx.strokeStyle = 'rgba(11, 14, 20, 0.55)';
    ctx.lineWidth = 2.4;
    ctx.stroke();

    // Dorsal armored spine plate
    ctx.beginPath();
    ctx.ellipse(-r * 0.14, 0, r * 0.56, r * 0.46, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(15, 23, 18, 0.48)';
    ctx.fill();

    // Two pulsing bioluminescent acid sacs on shoulders
    const pulse = 0.84 + Math.sin(tick * 0.12) * 0.16;
    for (const sy of [-r * 0.44, r * 0.44]) {
      ctx.beginPath();
      ctx.ellipse(-r * 0.18, sy, r * 0.26 * pulse, r * 0.18 * pulse, sy > 0 ? 0.3 : -0.3, 0, Math.PI * 2);
      ctx.fillStyle = '#a3e635';
      ctx.fill();
      ctx.strokeStyle = '#1a2e05';
      ctx.lineWidth = 1.1;
      ctx.stroke();
    }

    // Forward chitin mandible crest
    ctx.beginPath();
    ctx.moveTo(r * 0.15, -5.5);
    ctx.lineTo(r * 0.78, 0);
    ctx.lineTo(r * 0.15, 5.5);
    ctx.lineTo(r * 0.35, 0);
    ctx.closePath();
    ctx.fillStyle = '#d9f99d';
    ctx.fill();
  } else if (faction === 'BARROW_COURT') {
    // Bone Warden: obsidian ribcage armor + horned skull helm
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fillStyle = fillColor;
    ctx.fill();
    ctx.strokeStyle = isRisen ? '#e9d5ff' : '#3b0764';
    ctx.lineWidth = 2.6;
    ctx.stroke();

    // Dark recessed pauldrons
    ctx.beginPath();
    ctx.arc(-r * 0.06, 0, r * 0.7, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(11, 10, 20, 0.56)';
    ctx.fill();

    // Curved bone horns sweeping back from helm
    ctx.beginPath();
    ctx.moveTo(r * 0.15, -r * 0.34);
    ctx.quadraticCurveTo(-r * 0.22, -r * 0.92, -r * 0.62, -r * 0.74);
    ctx.moveTo(r * 0.15, r * 0.34);
    ctx.quadraticCurveTo(-r * 0.22, r * 0.92, -r * 0.62, r * 0.74);
    ctx.strokeStyle = '#e2d9f3';
    ctx.lineWidth = 3.0;
    ctx.lineCap = 'round';
    ctx.stroke();

    // Central skull crown plate
    ctx.beginPath();
    ctx.arc(r * 0.08, 0, r * 0.38, 0, Math.PI * 2);
    ctx.fillStyle = '#ddd6fe';
    ctx.fill();

    // Glowing amethyst eyes facing forward
    ctx.fillStyle = '#7e22ce';
    ctx.beginPath();
    ctx.arc(r * 0.24, -2.6, 1.8, 0, Math.PI * 2);
    ctx.arc(r * 0.24, 2.6, 1.8, 0, Math.PI * 2);
    ctx.fill();
  } else if (faction === 'CLOCKWORK_GUILD') {
    // Aegis Automaton: riveted octagonal brass body + slowly rotating back-gear + furnace vents
    // Rotating back gear protruding behind shoulder
    ctx.save();
    drawGear(ctx, -r * 0.52, 0, r * 0.42, r * 0.56, 8, tick * 0.035);
    ctx.fillStyle = '#b45309';
    ctx.fill();
    ctx.strokeStyle = '#fef3c7';
    ctx.lineWidth = 1.1;
    ctx.stroke();
    ctx.restore();

    // Main riveted chassis
    drawOctagon(ctx, r * 0.98);
    ctx.fillStyle = fillColor;
    ctx.fill();
    ctx.strokeStyle = isRisen ? '#c4b5fd' : '#d97706';
    ctx.lineWidth = 2.6;
    ctx.stroke();

    // Inner bronze boiler hatch
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.54, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(28, 22, 16, 0.58)';
    ctx.fill();
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 1.3;
    ctx.stroke();

    // Glowing furnace core slit facing forward
    ctx.beginPath();
    ctx.arc(r * 0.12, 0, r * 0.24, 0, Math.PI * 2);
    ctx.fillStyle = '#fb923c';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(r * 0.14, 0, r * 0.12, 0, Math.PI * 2);
    ctx.fillStyle = '#fef08a';
    ctx.fill();

    // Twin copper steam vent caps
    for (const vy of [-r * 0.52, r * 0.52]) {
      ctx.beginPath();
      ctx.arc(-r * 0.22, vy, 3.2, 0, Math.PI * 2);
      ctx.fillStyle = '#78350f';
      ctx.fill();
      ctx.strokeStyle = '#fcd34d';
      ctx.lineWidth = 1.1;
      ctx.stroke();
    }
  } else {
    // Iron Covenant Iron Bastion: layered steel pauldrons + golden visor chevron
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fillStyle = fillColor;
    ctx.fill();
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = isRisen ? 2.8 : 2.4;
    ctx.stroke();

    // Shoulder pauldrons
    for (const py of [-r * 0.45, r * 0.45]) {
      ctx.beginPath();
      ctx.ellipse(-r * 0.1, py, r * 0.48, r * 0.34, 0, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(11, 14, 20, 0.32)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }

    // Center helm with gilded ridge
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.42, 0, Math.PI * 2);
    ctx.fillStyle = '#1e293b';
    ctx.fill();
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(r * 0.12, -4.5);
    ctx.lineTo(r * 0.72, 0);
    ctx.lineTo(r * 0.12, 4.5);
    ctx.closePath();
    ctx.fillStyle = '#f8fafc';
    ctx.fill();
  }

  drawShieldArc(ctx, r, faction, blockFlash);
}

function drawSkirmisherByFaction(
  ctx: CanvasRenderingContext2D,
  r: number,
  faction: FactionId,
  fillColor: string,
  strokeColor: string,
  swiftStep: boolean,
  tick: number,
): void {
  if (faction === 'FLESH_WEAVERS') {
    // Stalker Mantis: curved bioluminescent twin scythe claws flanking bio-chevron body
    // Scythe arms
    ctx.beginPath();
    ctx.moveTo(r * 0.2, -r * 0.45);
    ctx.quadraticCurveTo(r * 1.15, -r * 1.05, r * 1.48, -r * 0.22);
    ctx.moveTo(r * 0.2, r * 0.45);
    ctx.quadraticCurveTo(r * 1.15, r * 1.05, r * 1.48, r * 0.22);
    ctx.strokeStyle = swiftStep ? '#fef08a' : '#a3e635';
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    ctx.stroke();

    // Chitin raptor chevron body
    ctx.beginPath();
    ctx.moveTo(r * 1.15, 0);
    ctx.lineTo(-r * 0.88, -r * 0.85);
    ctx.lineTo(-r * 0.42, 0);
    ctx.lineTo(-r * 0.88, r * 0.85);
    ctx.closePath();
    ctx.fillStyle = fillColor;
    ctx.fill();
    ctx.strokeStyle = swiftStep ? '#fef08a' : strokeColor;
    ctx.lineWidth = 2;
    ctx.stroke();

    // Glowing predator eyes
    ctx.fillStyle = '#d9f99d';
    ctx.beginPath();
    ctx.arc(r * 0.48, -2.3, 1.5, 0, Math.PI * 2);
    ctx.arc(r * 0.48, 2.3, 1.5, 0, Math.PI * 2);
    ctx.fill();
  } else if (faction === 'BARROW_COURT') {
    // Wraith Reaver: crescent phantom scythe blades + tattered spectral cloak
    // Twin curved violet ghost scythes
    ctx.beginPath();
    ctx.arc(r * 0.35, -r * 0.42, r * 0.72, -1.35, 0.3);
    ctx.strokeStyle = swiftStep ? '#fef08a' : '#d8b4fe';
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(r * 0.35, r * 0.42, r * 0.72, -0.3, 1.35);
    ctx.strokeStyle = swiftStep ? '#fef08a' : '#d8b4fe';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // Tattered hooded wraith cloak
    ctx.beginPath();
    ctx.moveTo(r * 1.25, 0);
    ctx.lineTo(-r * 0.4, -r * 0.9);
    ctx.lineTo(-r * 1.05, -r * 0.6);
    ctx.lineTo(-r * 0.62, -r * 0.2);
    ctx.lineTo(-r * 1.1, 0);
    ctx.lineTo(-r * 0.62, r * 0.2);
    ctx.lineTo(-r * 1.05, r * 0.6);
    ctx.lineTo(-r * 0.4, r * 0.9);
    ctx.closePath();
    ctx.fillStyle = fillColor;
    ctx.fill();
    ctx.strokeStyle = '#c4b5fd';
    ctx.lineWidth = 1.9;
    ctx.stroke();

    // Spectral cowl core
    ctx.beginPath();
    ctx.arc(r * 0.25, 0, r * 0.3, 0, Math.PI * 2);
    ctx.fillStyle = '#0f0a1a';
    ctx.fill();
    ctx.fillStyle = '#e9d5ff';
    ctx.beginPath();
    ctx.arc(r * 0.38, 0, 1.8, 0, Math.PI * 2);
    ctx.fill();
  } else if (faction === 'CLOCKWORK_GUILD') {
    // Gyro-Strider: twin spinning buzz-saw blades on flanks + brass wing fuselage
    const sawRot = tick * 0.32;
    for (const sy of [-r * 0.78, r * 0.78]) {
      drawGear(ctx, r * 0.28, sy, r * 0.32, r * 0.48, 7, sy > 0 ? sawRot : -sawRot);
      ctx.fillStyle = swiftStep ? '#fef08a' : '#e2e8f0';
      ctx.fill();
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // Brass arrow chassis
    ctx.beginPath();
    ctx.moveTo(r * 1.32, 0);
    ctx.lineTo(-r * 0.85, -r * 0.76);
    ctx.lineTo(-r * 0.35, 0);
    ctx.lineTo(-r * 0.85, r * 0.76);
    ctx.closePath();
    ctx.fillStyle = fillColor;
    ctx.fill();
    ctx.strokeStyle = swiftStep ? '#fef08a' : '#f59e0b';
    ctx.lineWidth = 2.1;
    ctx.stroke();

    // Copper pinion core
    ctx.beginPath();
    ctx.arc(r * 0.1, 0, r * 0.26, 0, Math.PI * 2);
    ctx.fillStyle = '#7dd3fc';
    ctx.fill();
  } else {
    // Iron Covenant Daggerblade: sleek twin-dagger chevron + gilded collar
    // Twin forward dagger blades
    ctx.beginPath();
    ctx.moveTo(r * 0.4, -r * 0.45);
    ctx.lineTo(r * 1.42, -r * 0.16);
    ctx.moveTo(r * 0.4, r * 0.45);
    ctx.lineTo(r * 1.42, r * 0.16);
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 2.1;
    ctx.lineCap = 'round';
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(r * 1.25, 0);
    ctx.lineTo(-r * 0.95, -r * 0.92);
    ctx.lineTo(-r * 0.36, 0);
    ctx.lineTo(-r * 0.95, r * 0.92);
    ctx.closePath();
    ctx.fillStyle = fillColor;
    ctx.fill();
    ctx.strokeStyle = swiftStep ? '#fef08a' : strokeColor;
    ctx.lineWidth = swiftStep ? 2.5 : 2;
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(r * 0.78, 0);
    ctx.lineTo(-r * 0.2, 0);
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 1.8;
    ctx.stroke();
  }
}

function drawArcanistByFaction(
  ctx: CanvasRenderingContext2D,
  r: number,
  faction: FactionId,
  fillColor: string,
  strokeColor: string,
  color: string,
  isRisen: boolean,
  tick: number,
): void {
  if (faction === 'FLESH_WEAVERS') {
    // Bile Splicer: hooded bio-alchemist + twin glowing chartreuse venom vials + mutating orb
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fillStyle = fillColor;
    ctx.fill();
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = isRisen ? 2.6 : 2.2;
    ctx.stroke();

    // Inner hooded cloak shadow
    ctx.beginPath();
    ctx.arc(-r * 0.08, 0, r * 0.7, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(10, 18, 12, 0.56)';
    ctx.fill();

    // Twin glowing acid-lime flasks on hip/shoulders
    const pulse = 0.85 + Math.sin(tick * 0.15) * 0.15;
    for (const fy of [-r * 0.62, r * 0.62]) {
      ctx.beginPath();
      ctx.arc(-r * 0.18, fy, 3.8 * pulse, 0, Math.PI * 2);
      ctx.fillStyle = '#bef264';
      ctx.fill();
      ctx.strokeStyle = '#365314';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }

    // Forward bubbling bio-focus orb
    ctx.beginPath();
    ctx.arc(r * 0.42, 0, r * 0.34, 0, Math.PI * 2);
    ctx.fillStyle = '#ecfccb';
    ctx.fill();
    ctx.strokeStyle = '#84cc16';
    ctx.lineWidth = 1.8;
    ctx.stroke();
  } else if (faction === 'BARROW_COURT') {
    // Lich Prelate: dark necromancer mantle + 4 orbiting bone shards + amethyst soul crystal
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fillStyle = fillColor;
    ctx.fill();
    ctx.strokeStyle = '#c4b5fd';
    ctx.lineWidth = 2.2;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(0, 0, r * 0.72, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(14, 10, 26, 0.62)';
    ctx.fill();

    // Orbiting bone shards around mantle
    const orbitRot = tick * 0.04;
    for (let i = 0; i < 4; i++) {
      const a = orbitRot + (i * Math.PI) / 2;
      const sx = Math.cos(a) * (r * 0.92);
      const sy = Math.sin(a) * (r * 0.92);
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(a + Math.PI / 2);
      ctx.beginPath();
      ctx.moveTo(0, -3.5);
      ctx.lineTo(1.7, 0);
      ctx.lineTo(0, 3.5);
      ctx.lineTo(-1.7, 0);
      ctx.closePath();
      ctx.fillStyle = '#ede9fe';
      ctx.fill();
      ctx.restore();
    }

    // Amethyst phylactery diamond core
    const d = r * 0.56;
    ctx.beginPath();
    ctx.moveTo(d * 1.25, 0);
    ctx.lineTo(0, -d * 0.72);
    ctx.lineTo(-d * 0.82, 0);
    ctx.lineTo(0, d * 0.72);
    ctx.closePath();
    ctx.fillStyle = '#e9d5ff';
    ctx.fill();
    ctx.strokeStyle = '#a855f7';
    ctx.lineWidth = 1.8;
    ctx.stroke();
  } else if (faction === 'CLOCKWORK_GUILD') {
    // Tesla Coilwright: octagonal brass body + dual copper Tesla prongs + crackling cyan arc
    drawOctagon(ctx, r * 0.96);
    ctx.fillStyle = fillColor;
    ctx.fill();
    ctx.strokeStyle = isRisen ? '#c4b5fd' : '#d97706';
    ctx.lineWidth = 2.3;
    ctx.stroke();

    // Dual copper Tesla coil towers flanking forward arc
    for (const cy of [-r * 0.66, r * 0.66]) {
      ctx.beginPath();
      ctx.arc(r * 0.34, cy, 4.1, 0, Math.PI * 2);
      ctx.fillStyle = '#b45309';
      ctx.fill();
      ctx.strokeStyle = '#7dd3fc';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    // Crackling mini cyan spark jumping between prongs
    const jitter = Math.sin(tick * 0.65) * 2.4;
    ctx.beginPath();
    ctx.moveTo(r * 0.34, -r * 0.55);
    ctx.lineTo(r * 0.66 + jitter * 0.4, -r * 0.16);
    ctx.lineTo(r * 0.48 - jitter * 0.4, r * 0.18);
    ctx.lineTo(r * 0.34, r * 0.55);
    ctx.strokeStyle = '#bae6fd';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Central glass arc-condenser orb
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.44, 0, Math.PI * 2);
    ctx.fillStyle = '#0c4a6e';
    ctx.fill();
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.8;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(r * 0.1, 0, r * 0.22, 0, Math.PI * 2);
    ctx.fillStyle = '#e0f2fe';
    ctx.fill();
  } else {
    // Iron Covenant Runesmith: robed battlemage + spinning brass astrolabe + radiant diamond focus
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fillStyle = fillColor;
    ctx.fill();
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = isRisen ? 2.6 : 2.2;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(0, 0, r * 0.72, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(11, 14, 20, 0.5)';
    ctx.fill();

    // Rotating brass astrolabe arc
    ctx.save();
    ctx.rotate(tick * 0.03);
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.74, 0, Math.PI * 1.45);
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();

    // Luminous inner focus diamond
    const d = r * 0.58;
    ctx.beginPath();
    ctx.moveTo(d * 1.2, 0);
    ctx.lineTo(0, -d * 0.8);
    ctx.lineTo(-d * 0.9, 0);
    ctx.lineTo(0, d * 0.8);
    ctx.closePath();
    ctx.fillStyle = '#fef3c7';
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }
}

/**
 * Draws the unit's unique faction-specific top-down battlefield sprite.
 * Assumes ctx is already translated to (drawX, drawY) and rotated to u.angle.
 */
export function drawFactionUnitBody(
  ctx: CanvasRenderingContext2D,
  u: Readonly<UnitEntity>,
  faction: FactionId,
  color: string,
  tick: number,
): void {
  const fillColor = u.hitFlashTicks > 0 ? '#ffffff' : color;
  const strokeColor = u.isRisen ? '#c4b5fd' : '#0b0e14';

  if (u.isMinion) {
    drawMinionByFaction(ctx, u.radius, faction, fillColor, u.volatileExplosionPotency > 0, tick);
    return;
  }

  if (u.chassis === 'VANGUARD') {
    drawVanguardByFaction(
      ctx,
      u.radius,
      faction,
      fillColor,
      strokeColor,
      u.isRisen,
      u.shieldBlockFlashTicks > 0,
      tick,
    );
    return;
  }

  if (u.chassis === 'SKIRMISHER') {
    drawSkirmisherByFaction(
      ctx,
      u.radius,
      faction,
      fillColor,
      strokeColor,
      u.swiftStepTicks > 0,
      tick,
    );
    return;
  }

  drawArcanistByFaction(ctx, u.radius, faction, fillColor, strokeColor, color, u.isRisen, tick);
}

/**
 * Renders a live animated top-down preview token for the Unit Codex & tooltips.
 */
export function drawUnitTokenPreview(
  ctx: CanvasRenderingContext2D,
  size: number,
  faction: FactionId,
  unitKey: UnitAssetKey,
  color: string,
  tick: number,
): void {
  ctx.save();
  ctx.clearRect(0, 0, size, size);

  const cx = size * 0.5;
  const cy = size * 0.5;

  // Subtle circular petri pedestal
  const grad = ctx.createRadialGradient(cx, cy, size * 0.08, cx, cy, size * 0.48);
  grad.addColorStop(0, '#182032');
  grad.addColorStop(1, '#0b0e14');
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.46, 0, Math.PI * 2);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // Soft grounding shadow
  ctx.beginPath();
  ctx.ellipse(cx + 2, cy + 5, size * 0.24, size * 0.2, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
  ctx.fill();

  // Draw the exact top-down unit asset scaled crisply into the preview tile
  ctx.translate(cx, cy);
  const gentleIdleAngle = -Math.PI * 0.18 + Math.sin(tick * 0.025) * 0.14;
  ctx.rotate(gentleIdleAngle);

  const radius =
    unitKey === 'VANGUARD'
      ? size * 0.24
      : unitKey === 'ARCANIST'
        ? size * 0.22
        : unitKey === 'SKIRMISHER'
          ? size * 0.21
          : size * 0.18;

  if (unitKey === 'MINION') {
    drawMinionByFaction(ctx, radius, faction, color, false, tick);
  } else if (unitKey === 'VANGUARD') {
    drawVanguardByFaction(ctx, radius, faction, color, '#0b0e14', false, false, tick);
  } else if (unitKey === 'SKIRMISHER') {
    drawSkirmisherByFaction(ctx, radius, faction, color, '#0b0e14', false, tick);
  } else {
    drawArcanistByFaction(ctx, radius, faction, color, '#0b0e14', color, false, tick);
  }

  ctx.restore();
}
