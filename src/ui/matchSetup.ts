import { getFactionHook } from '../sim/factions/hooks.ts';
import type { ParticipantSetup, SoloMatchConfig } from '../sim/match.ts';
import type { BotPersona, FactionId } from '../sim/types.ts';
import { FACTION_PALETTE } from './sandbox.ts';

export interface BotSlotDraft {
  id: string;
  name: string;
  faction: FactionId;
  persona: BotPersona;
  color: string;
}

export interface SoloSetupFormState {
  matchSeed: number;
  spectateAllBots: boolean;
  playerName: string;
  playerFaction: FactionId;
  playerColor: string;
  playerSpectatePersona: BotPersona;
  bots: BotSlotDraft[];
}

export const BOT_PERSONA_INFO: Record<BotPersona, { label: string; summary: string }> = {
  SPECIALIST: {
    label: 'Specialist',
    summary: 'Banks Essence for Tier II Empowerments and Bolsters 2 core slots.',
  },
  TEMPO: {
    label: 'Tempo',
    summary: 'Expands early to 4–5 slots with aggressive Skirmisher dives.',
  },
  REACTIVE: {
    label: 'Reactive',
    summary: 'Reads last round’s Autopsy to draft direct counters to the leader.',
  },
  RANDOM: {
    label: 'Adaptive Random',
    summary: 'Deterministically selects one of the three personas from the match seed.',
  },
};

export function createDefaultSoloSetup(): SoloSetupFormState {
  return {
    matchSeed: 42,
    spectateAllBots: false,
    playerName: 'Your Warband',
    playerFaction: 'CLOCKWORK_GUILD',
    playerColor: FACTION_PALETTE[0].hex,
    playerSpectatePersona: 'REACTIVE',
    bots: [
      {
        id: 'bot-1',
        name: 'Chimera Host',
        faction: 'FLESH_WEAVERS',
        persona: 'SPECIALIST',
        color: FACTION_PALETTE[1].hex,
      },
      {
        id: 'bot-2',
        name: 'Crypt Wardens',
        faction: 'BARROW_COURT',
        persona: 'TEMPO',
        color: FACTION_PALETTE[2].hex,
      },
      {
        id: 'bot-3',
        name: 'Iron Vanguard',
        faction: 'NEUTRAL',
        persona: 'REACTIVE',
        color: FACTION_PALETTE[3].hex,
      },
    ],
  };
}

export function addBotOpponent(form: SoloSetupFormState): SoloSetupFormState {
  if (form.bots.length >= 3) return form;
  const idx = form.bots.length;
  const usedColors = new Set([form.playerColor, ...form.bots.map((b) => b.color)]);
  const nextColor =
    FACTION_PALETTE.find((p) => !usedColors.has(p.hex))?.hex ??
    FACTION_PALETTE[(idx + 1) % FACTION_PALETTE.length].hex;
  const defaultFactions: FactionId[] = ['FLESH_WEAVERS', 'BARROW_COURT', 'CLOCKWORK_GUILD'];
  const defaultPersonas: BotPersona[] = ['SPECIALIST', 'TEMPO', 'REACTIVE'];

  return {
    ...form,
    bots: [
      ...form.bots,
      {
        id: `bot-${idx + 1}-${form.bots.length}`,
        name: `Bot ${idx + 1}`,
        faction: defaultFactions[idx % defaultFactions.length],
        persona: defaultPersonas[idx % defaultPersonas.length],
        color: nextColor,
      },
    ],
  };
}

export function removeBotOpponent(form: SoloSetupFormState, botId: string): SoloSetupFormState {
  if (form.bots.length <= 1) return form;
  return {
    ...form,
    bots: form.bots.filter((b) => b.id !== botId),
  };
}

export function buildMatchConfigFromSetup(form: SoloSetupFormState): SoloMatchConfig {
  const playerParticipant: ParticipantSetup = {
    id: 'player-1',
    name: form.spectateAllBots
      ? `${getFactionHook(form.playerFaction).displayName} AI`
      : form.playerName.trim() || 'Your Warband',
    color: form.playerColor,
    faction: form.playerFaction,
    isBot: form.spectateAllBots,
    botPersona: form.playerSpectatePersona,
  };

  const botParticipants: ParticipantSetup[] = form.bots.map((b, i) => ({
    id: `bot-${i + 1}`,
    name: b.name.trim() || `Bot ${i + 1}`,
    color: b.color,
    faction: b.faction,
    isBot: true,
    botPersona: b.persona,
  }));

  return {
    matchSeed: Math.max(1, Math.floor(form.matchSeed) || 1),
    spectateAllBots: form.spectateAllBots,
    participants: [playerParticipant, ...botParticipants],
  };
}
