import type { SimEventCue, SimSnapshot } from "../sim/types.ts";

const STORAGE_MUTE_KEY = "abyssal_hunter_muted";
const STORAGE_VOL_KEY = "abyssal_hunter_volume";

/**
 * Stateless diff-driven Web Audio API procedural sound synthesizer.
 * Reads `SimSnapshot.cues` and never mutates simulation state.
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private volume = 0.65;
  private lastCueId = 0;
  private lastPlayTimeByKind = new Map<string, number>();

  constructor() {
    if (typeof window !== "undefined") {
      try {
        this.muted = window.localStorage.getItem(STORAGE_MUTE_KEY) === "1";
        const savedVol = Number(window.localStorage.getItem(STORAGE_VOL_KEY));
        if (Number.isFinite(savedVol) && savedVol >= 0 && savedVol <= 1) {
          this.volume = savedVol;
        }
      } catch {
        // Ignore storage errors in sandboxed iframes
      }
    }
  }

  unlock(): void {
    if (typeof window === "undefined") return;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.noiseBuffer = this.createWhiteNoiseBuffer(this.ctx);
    }
    if (this.ctx.state === "suspended") {
      void this.ctx.resume();
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  getVolume(): number {
    return this.volume;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    try {
      window.localStorage.setItem(STORAGE_MUTE_KEY, muted ? "1" : "0");
    } catch {
      // Ignore
    }
  }

  setVolume(vol: number): void {
    this.volume = Math.max(0, Math.min(1, vol));
    try {
      window.localStorage.setItem(STORAGE_VOL_KEY, String(this.volume));
    } catch {
      // Ignore
    }
  }

  resetCursor(): void {
    this.lastCueId = 0;
    this.lastPlayTimeByKind.clear();
  }

  private createWhiteNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = ctx.sampleRate;
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let seed = 0x12345678;
    for (let i = 0; i < length; i++) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      data[i] = seed / 2147483648 - 1;
    }
    return buffer;
  }

  processSnapshot(snapshot: SimSnapshot): void {
    if (snapshot.tick <= 1) {
      this.lastCueId = 0;
    }
    if (this.muted || this.volume <= 0.001 || !this.ctx || this.ctx.state !== "running") {
      return;
    }

    for (let i = 0; i < snapshot.cues.length; i++) {
      const cue = snapshot.cues[i];
      if (cue.id <= this.lastCueId) continue;
      this.playCue(cue);
      this.lastCueId = cue.id;
    }
  }

  private canTrigger(kind: string, minGapSec: number): boolean {
    if (!this.ctx) return false;
    const now = this.ctx.currentTime;
    const prev = this.lastPlayTimeByKind.get(kind) ?? -10;
    if (now - prev < minGapSec) return false;
    this.lastPlayTimeByKind.set(kind, now);
    return true;
  }

  private playCue(cue: SimEventCue): void {
    if (!this.ctx) return;
    const gainScale = this.volume * Math.max(0.35, Math.min(1.2, cue.intensity));

    switch (cue.kind) {
      case "COLLISION_THUD":
        if (this.canTrigger(cue.kind, 0.06)) this.synthThud(gainScale);
        break;
      case "REEF_BOUNCE":
        if (this.canTrigger(cue.kind, 0.08)) this.synthReefKnock(gainScale);
        break;
      case "SPIKE_HIT":
        if (this.canTrigger(cue.kind, 0.07)) this.synthSpikeClang(gainScale);
        break;
      case "SUPERHEATED_HIT":
        if (this.canTrigger(cue.kind, 0.07)) {
          this.synthSpikeClang(gainScale * 1.15);
          this.synthAcidSizzle(gainScale * 0.8);
        }
        break;
      case "LIMB_SEVER":
        if (this.canTrigger(cue.kind, 0.08)) this.synthLimbSever(gainScale * 1.1);
        break;
      case "LIMB_REGROW":
        if (this.canTrigger(cue.kind, 0.1)) this.synthLimbRegrow(gainScale);
        break;
      case "SCRAP_EAT":
        if (this.canTrigger(cue.kind, 0.08)) this.synthScrapEat(gainScale);
        break;
      case "BLOOM_SPAWN":
        if (this.canTrigger(cue.kind, 0.2)) this.synthBloomSpawn(gainScale);
        break;
      case "BLOOM_CONSUME":
        if (this.canTrigger(cue.kind, 0.15)) this.synthBloomConsume(gainScale * 1.15);
        break;
      case "BUMPER_BOING":
        if (this.canTrigger(cue.kind, 0.06)) this.synthBumperBoing(gainScale * 1.05);
        break;
      case "BUMPER_BLAST":
      case "SLINGSHOT_BLAST":
        if (this.canTrigger(cue.kind, 0.09)) this.synthBumperBlast(gainScale * 1.1);
        break;
      case "JET_BURST":
        if (this.canTrigger(cue.kind, 0.08)) this.synthJetWhoosh(gainScale);
        break;
      case "SPITTER_FIRE":
        if (this.canTrigger(cue.kind, 0.07)) this.synthSpitterPop(gainScale);
        break;
      case "ACID_HIT":
      case "SIEGE_HIT":
        if (this.canTrigger(cue.kind, 0.06)) this.synthAcidSizzle(gainScale);
        break;
      case "HARPOON_FIRE":
        if (this.canTrigger(cue.kind, 0.08)) this.synthHarpoonFire(gainScale);
        break;
      case "HARPOON_LATCH":
        if (this.canTrigger(cue.kind, 0.08)) this.synthHarpoonLatch(gainScale);
        break;
      case "GRINDER_SHRED":
        if (this.canTrigger(cue.kind, 0.09)) this.synthGrinderBuzz(gainScale);
        break;
      case "BLISTER_EXPLODE":
      case "REACTIVE_BLAST":
      case "MINE_EXPLODE":
      case "BOMB_EXPLODE":
        if (this.canTrigger(cue.kind, 0.1)) this.synthBlisterDrop(gainScale * 1.1);
        break;
      case "CHAIN_TRIGGER":
        if (this.canTrigger(cue.kind, 0.14)) this.synthHarpoonLatch(gainScale * 1.1);
        break;
      case "GRAVITY_PULL":
        if (this.canTrigger(cue.kind, 0.24)) this.synthThud(gainScale * 0.45);
        break;
      case "MITOSIS_SPAWN":
      case "VAMPIRISM_HEAL":
        if (this.canTrigger(cue.kind, 0.14)) this.synthSpitterPop(gainScale * 0.85);
        break;
      case "CHITIN_BLOCK":
        if (this.canTrigger(cue.kind, 0.06)) this.synthChitinKnock(gainScale);
        break;
      case "FLESH_HIT":
        if (this.canTrigger(cue.kind, 0.08)) this.synthThud(gainScale * 0.52);
        break;
      case "CREATURE_KO":
        if (this.canTrigger(cue.kind, 0.25)) this.synthCreatureKO(gainScale);
        break;
    }
  }

  private synthThud(vol: number): void {
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(130, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.13);
    gain.gain.setValueAtTime(0.28 * vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.15);
  }

  private synthReefKnock(vol: number): void {
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(175, now);
    osc.frequency.exponentialRampToValueAtTime(64, now + 0.11);
    gain.gain.setValueAtTime(0.22 * vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  private synthLimbSever(vol: number): void {
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    // Crisp bone-crack transient
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(95, now + 0.18);
    gain.gain.setValueAtTime(0.26 * vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.21);

    if (this.noiseBuffer) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.setValueAtTime(1400, now);
      filter.frequency.exponentialRampToValueAtTime(320, now + 0.14);
      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.24 * vol, now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
      src.connect(filter).connect(nGain).connect(ctx.destination);
      src.start(now);
      src.stop(now + 0.16);
    }
  }

  private synthLimbRegrow(vol: number): void {
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    [392, 523.25, 659.25].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      const t = now + i * 0.045;
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.14 * vol, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.19);
    });
  }

  private synthScrapEat(vol: number): void {
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(280, now);
    osc.frequency.exponentialRampToValueAtTime(590, now + 0.09);
    gain.gain.setValueAtTime(0.2 * vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  private synthBloomSpawn(vol: number): void {
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    [330, 495].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      const t = now + i * 0.07;
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.13 * vol, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.36);
    });
  }

  private synthBloomConsume(vol: number): void {
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    [440, 554.37, 659.25, 880].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      const t = now + i * 0.035;
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.14 * vol, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.3);
    });
  }

  private synthSpikeClang(vol: number): void {
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    for (const freq of [620, 945]) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.72, now + 0.12);
      gain.gain.setValueAtTime(0.14 * vol, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.14);
    }
  }

  private synthBumperBoing(vol: number): void {
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(185, now);
    osc.frequency.exponentialRampToValueAtTime(430, now + 0.08);
    osc.frequency.exponentialRampToValueAtTime(240, now + 0.22);
    gain.gain.setValueAtTime(0.24 * vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.25);
  }

  private synthBumperBlast(vol: number): void {
    this.synthBumperBoing(vol);
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(160, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.24);
    gain.gain.setValueAtTime(0.32 * vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.26);
  }

  private synthJetWhoosh(vol: number): void {
    const ctx = this.ctx!;
    if (!this.noiseBuffer) return;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(480, now);
    filter.frequency.exponentialRampToValueAtTime(1350, now + 0.09);
    filter.frequency.exponentialRampToValueAtTime(360, now + 0.24);
    filter.Q.value = 1.6;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.24 * vol, now + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);

    src.connect(filter).connect(gain).connect(ctx.destination);
    src.start(now);
    src.stop(now + 0.27);
  }

  private synthSpitterPop(vol: number): void {
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(340, now);
    osc.frequency.exponentialRampToValueAtTime(125, now + 0.11);
    gain.gain.setValueAtTime(0.22 * vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  private synthAcidSizzle(vol: number): void {
    const ctx = this.ctx!;
    if (!this.noiseBuffer) return;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = "highpass";
    filter.frequency.setValueAtTime(2200, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.16 * vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    src.connect(filter).connect(gain).connect(ctx.destination);
    src.start(now);
    src.stop(now + 0.17);
  }

  private synthHarpoonFire(vol: number): void {
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(260, now);
    osc.frequency.exponentialRampToValueAtTime(780, now + 0.09);
    gain.gain.setValueAtTime(0.14 * vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.12);
  }

  private synthHarpoonLatch(vol: number): void {
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "square";
    osc.frequency.setValueAtTime(840, now);
    osc.frequency.setValueAtTime(1120, now + 0.04);
    gain.gain.setValueAtTime(0.12 * vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.14);
  }

  private synthGrinderBuzz(vol: number): void {
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(145, now);
    osc.frequency.linearRampToValueAtTime(190, now + 0.06);
    gain.gain.setValueAtTime(0.12 * vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.09);
  }

  private synthBlisterDrop(vol: number): void {
    const ctx = this.ctx!;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(105, now);
    osc.frequency.exponentialRampToValueAtTime(28, now + 0.36);
    gain.gain.setValueAtTime(0.42 * vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.4);

    if (this.noiseBuffer) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(1100, now);
      filter.frequency.exponentialRampToValueAtTime(180, now + 0.32);
      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.26 * vol, now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
      src.connect(filter).connect(nGain).connect(ctx.destination);
      src.start(now);
      src.stop(now + 0.35);
    }
  }

  private synthChitinKnock(vol: number): void {
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(420, now);
    osc.frequency.exponentialRampToValueAtTime(280, now + 0.07);
    gain.gain.setValueAtTime(0.18 * vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.09);
  }

  private synthCreatureKO(vol: number): void {
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    for (const startFreq of [220, 165, 110]) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(startFreq, now);
      osc.frequency.exponentialRampToValueAtTime(startFreq * 0.45, now + 0.55);
      gain.gain.setValueAtTime(0.16 * vol, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.58);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.6);
    }
  }
}

export const soundEngine = new SoundEngine();
