import type { SimSnapshot } from '../sim/types.ts';

const STORAGE_MUTED_KEY = 'warband_audio_muted';
const STORAGE_VOLUME_KEY = 'warband_audio_volume';
const MAX_CUES_PER_TYPE_PER_FRAME = 3;

export interface AudioSettings {
  muted: boolean;
  volume: number;
}

type SettingsListener = (settings: AudioSettings) => void;

/**
 * Zero-dependency procedural Web Audio synthesizer driven by SimSnapshot diffs and UI actions.
 */
class ProceduralSoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private volume = 0.55;
  private listeners = new Set<SettingsListener>();

  // Snapshot diff state (resets automatically on new battle/seed)
  private lastTick = -1;
  private lastSeed = -1;
  private lastCueId = 0;
  private seenVisualIds = new Set<number>();
  private lastHoverAt = 0;

  constructor() {
    if (typeof window !== 'undefined') {
      try {
        const storedMuted = window.localStorage.getItem(STORAGE_MUTED_KEY);
        if (storedMuted === 'true') this.muted = true;
        const storedVol = window.localStorage.getItem(STORAGE_VOLUME_KEY);
        if (storedVol !== null) {
          const parsed = Number.parseFloat(storedVol);
          if (!Number.isNaN(parsed)) {
            this.volume = Math.max(0, Math.min(1, parsed));
          }
        }
      } catch {
        // Ignore storage errors in restricted iframes
      }

      const unlock = () => {
        this.unlock();
      };
      window.addEventListener('pointerdown', unlock, { passive: true });
      window.addEventListener('keydown', unlock, { passive: true });
    }
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtor) return null;
      this.ctx = new AudioCtor();

      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -14;
      this.compressor.knee.value = 18;
      this.compressor.ratio.value = 6;
      this.compressor.attack.value = 0.003;
      this.compressor.release.value = 0.14;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : this.volume;

      this.compressor.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);

      this.noiseBuffer = this.createNoiseBuffer(this.ctx);
    }
    return this.ctx;
  }

  private createNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * 0.5);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let seed = 0x13579bdf;
    for (let i = 0; i < length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      data[i] = (seed / 4294967296) * 2 - 1;
    }
    return buffer;
  }

  public unlock(): void {
    const ctx = this.ensureContext();
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(() => {
        // Ignore autoplay rejections until next user gesture
      });
    }
  }

  public getSettings(): AudioSettings {
    return { muted: this.muted, volume: this.volume };
  }

  public subscribe(listener: SettingsListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emitSettings(): void {
    const snap = this.getSettings();
    for (const l of this.listeners) l(snap);
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.015);
    }
    try {
      window.localStorage.setItem(STORAGE_MUTED_KEY, String(this.muted));
    } catch {
      // ignore
    }
    this.emitSettings();
  }

  public toggleMute(): void {
    this.unlock();
    this.setMuted(!this.muted);
  }

  public setVolume(volume: number): void {
    this.unlock();
    this.volume = Math.max(0, Math.min(1, volume));
    if (this.volume > 0 && this.muted) {
      this.muted = false;
    }
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.015);
    }
    try {
      window.localStorage.setItem(STORAGE_VOLUME_KEY, String(this.volume));
      window.localStorage.setItem(STORAGE_MUTED_KEY, String(this.muted));
    } catch {
      // ignore
    }
    this.emitSettings();
  }

  private getOutput(): { ctx: AudioContext; out: AudioNode; now: number } | null {
    if (this.muted || this.volume <= 0.001) return null;
    const ctx = this.ensureContext();
    if (!ctx || !this.compressor || ctx.state !== 'running') return null;
    return { ctx, out: this.compressor, now: ctx.currentTime };
  }

  private jitter(base: number, pct = 0.08): number {
    return base * (1 + (Math.random() * 2 - 1) * pct);
  }

  public resetBattleDiff(): void {
    this.lastTick = -1;
    this.lastSeed = -1;
    this.lastCueId = 0;
    this.seenVisualIds.clear();
  }

  /**
   * Process consecutive SimSnapshot frames and synthesize throttled procedural combat SFX.
   */
  public processSnapshot(snapshot: Readonly<SimSnapshot>, active = true): void {
    if (snapshot.tick < this.lastTick || snapshot.seed !== this.lastSeed) {
      this.resetBattleDiff();
      this.lastSeed = snapshot.seed;
    }
    if (snapshot.tick === this.lastTick) return;
    this.lastTick = snapshot.tick;

    if (!active) {
      // Still advance cursors silently so unmuting/entering battle doesn't replay backlog
      for (const cue of snapshot.combatCues) {
        if (cue.id > this.lastCueId) this.lastCueId = cue.id;
      }
      for (const ev of snapshot.visualEvents) {
        this.seenVisualIds.add(ev.id);
      }
      return;
    }

    const counts: Record<string, number> = {};
    const allow = (bucket: string): boolean => {
      const cur = counts[bucket] ?? 0;
      if (cur >= MAX_CUES_PER_TYPE_PER_FRAME) return false;
      counts[bucket] = cur + 1;
      return true;
    };

    for (const cue of snapshot.combatCues) {
      if (cue.id <= this.lastCueId) continue;
      this.lastCueId = cue.id;

      if (cue.kind === 'PROJECTILE_LAUNCH') {
        if (allow('proj')) {
          this.playProjectileLaunch(cue.projectileKind === 'ACID_BILE');
        }
      } else if (cue.kind === 'SHIELD_BLOCK') {
        if (allow('shield')) this.playShieldBlock();
      } else if (cue.kind === 'MELEE_HIT') {
        if (allow('melee')) this.playMeleeHit();
      } else if (cue.kind === 'UNIT_DEATH') {
        if (allow('death')) this.playDeathBurst(Boolean(cue.isMinion));
      } else if (cue.kind === 'RUNE_FIRE') {
        if (cue.effect === 'SIPHON_TETHER' && allow('siphon')) {
          this.playSiphonHum();
        } else if (cue.effect === 'WARD_PULSE' && allow('ward')) {
          this.playWardChime();
        }
      } else if (cue.kind === 'SOUL_SHACKLE') {
        if (allow('shackle')) this.playSoulShackle();
      }
    }

    for (const ev of snapshot.visualEvents) {
      if (this.seenVisualIds.has(ev.id)) continue;
      this.seenVisualIds.add(ev.id);

      if (ev.kind === 'SHOCKWAVE' || ev.kind === 'SHOCKWAVE_AFTERSHOCK') {
        if (allow('shockwave')) this.playShockwave(ev.kind === 'SHOCKWAVE_AFTERSHOCK');
      } else if (ev.kind === 'ARC_TESLA') {
        if (allow('tesla')) this.playTeslaArc();
      }
    }

    if (this.seenVisualIds.size > 400) {
      this.seenVisualIds = new Set(snapshot.visualEvents.map((v) => v.id));
    }
  }

  // -------------------------------------------------------------------------
  // COMBAT SYNTHESIS CUES
  // -------------------------------------------------------------------------

  private playProjectileLaunch(isAcid: boolean): void {
    const audio = this.getOutput();
    if (!audio) return;
    const { ctx, out, now } = audio;

    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = isAcid ? 'sine' : 'triangle';
    const startFreq = this.jitter(isAcid ? 390 : 680, 0.08);
    const endFreq = isAcid ? startFreq * 0.44 : startFreq * 0.48;
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(60, endFreq), now + 0.09);

    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(isAcid ? 550 : 1200, now);
    filter.Q.value = 1.6;

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.085, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.095);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(out);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  private playMeleeHit(): void {
    const audio = this.getOutput();
    if (!audio) return;
    const { ctx, out, now } = audio;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(this.jitter(142, 0.08), now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.085);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.11, now + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);

    osc.connect(gain);
    gain.connect(out);
    osc.start(now);
    osc.stop(now + 0.095);
  }

  private playShieldBlock(): void {
    const audio = this.getOutput();
    if (!audio) return;
    const { ctx, out, now } = audio;

    // Metallic harmonic ping (fundamental + bright clang partial)
    const freqs = [this.jitter(960, 0.06), this.jitter(1470, 0.06)];
    freqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = idx === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(f, now);
      osc.frequency.exponentialRampToValueAtTime(f * 0.94, now + 0.18);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(idx === 0 ? 0.12 : 0.07, now + 0.004);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.19);

      osc.connect(gain);
      gain.connect(out);
      osc.start(now);
      osc.stop(now + 0.2);
    });
  }

  private playShockwave(isAftershock: boolean): void {
    const audio = this.getOutput();
    if (!audio) return;
    const { ctx, out, now } = audio;

    // Sub-bass sine drop (140Hz -> 42Hz)
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(isAftershock ? 158 : 140, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.26);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(isAftershock ? 0.22 : 0.18, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);

    osc.connect(gain);
    gain.connect(out);
    osc.start(now);
    osc.stop(now + 0.29);

    // Short band-passed noise burst
    if (this.noiseBuffer) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(isAftershock ? 620 : 480, now);
      bp.Q.value = 1.2;

      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.001, now);
      nGain.gain.linearRampToValueAtTime(0.11, now + 0.008);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);

      src.connect(bp);
      bp.connect(nGain);
      nGain.connect(out);
      src.start(now);
      src.stop(now + 0.17);
    }
  }

  private playDeathBurst(isMinion: boolean): void {
    const audio = this.getOutput();
    if (!audio) return;
    const { ctx, out, now } = audio;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(isMinion ? 170 : 140, now);
    osc.frequency.exponentialRampToValueAtTime(isMinion ? 65 : 42, now + (isMinion ? 0.12 : 0.22));

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(isMinion ? 0.075 : 0.14, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (isMinion ? 0.13 : 0.24));

    osc.connect(gain);
    gain.connect(out);
    osc.start(now);
    osc.stop(now + 0.25);

    if (this.noiseBuffer && !isMinion) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(750, now);
      bp.Q.value = 1.4;
      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.001, now);
      nGain.gain.linearRampToValueAtTime(0.08, now + 0.006);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      src.connect(bp);
      bp.connect(nGain);
      nGain.connect(out);
      src.start(now);
      src.stop(now + 0.15);
    }
  }

  private playTeslaArc(): void {
    const audio = this.getOutput();
    if (!audio) return;
    const { ctx, out, now } = audio;

    // Electric crackle noise + high-frequency saw zap
    if (this.noiseBuffer) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(2200, now);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.11, now + 0.005);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      src.connect(hp);
      hp.connect(gain);
      gain.connect(out);
      src.start(now);
      src.stop(now + 0.15);
    }

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(this.jitter(1750, 0.08), now);
    osc.frequency.exponentialRampToValueAtTime(520, now + 0.11);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.06, now + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(gain);
    gain.connect(out);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  private playSiphonHum(): void {
    const audio = this.getOutput();
    if (!audio) return;
    const { ctx, out, now } = audio;

    [250, 375].forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, now);
      osc.frequency.linearRampToValueAtTime(f * 1.45, now + 0.24);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(idx === 0 ? 0.075 : 0.045, now + 0.05);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
      osc.connect(gain);
      gain.connect(out);
      osc.start(now);
      osc.stop(now + 0.27);
    });
  }

  private playWardChime(): void {
    const audio = this.getOutput();
    if (!audio) return;
    const { ctx, out, now } = audio;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(540, now);
    osc.frequency.exponentialRampToValueAtTime(810, now + 0.18);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.075, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    osc.connect(gain);
    gain.connect(out);
    osc.start(now);
    osc.stop(now + 0.21);
  }

  private playSoulShackle(): void {
    const audio = this.getOutput();
    if (!audio) return;
    const { ctx, out, now } = audio;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(340, now);
    osc.frequency.exponentialRampToValueAtTime(215, now + 0.22);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.08, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.23);
    osc.connect(gain);
    gain.connect(out);
    osc.start(now);
    osc.stop(now + 0.24);
  }

  // -------------------------------------------------------------------------
  // UI INTERACTION CUES
  // -------------------------------------------------------------------------

  public playHover(): void {
    const nowMs = typeof performance !== 'undefined' ? performance.now() : 0;
    if (nowMs - this.lastHoverAt < 55) return;
    this.lastHoverAt = nowMs;

    const audio = this.getOutput();
    if (!audio) return;
    const { ctx, out, now } = audio;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(740, now);
    osc.frequency.exponentialRampToValueAtTime(520, now + 0.028);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.032, now + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.032);
    osc.connect(gain);
    gain.connect(out);
    osc.start(now);
    osc.stop(now + 0.035);
  }

  public playSpend(): void {
    this.unlock();
    const audio = this.getOutput();
    if (!audio) return;
    const { ctx, out, now } = audio;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(780, now + 0.075);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.09, now + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    osc.connect(gain);
    gain.connect(out);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  public playSocket(): void {
    this.unlock();
    const audio = this.getOutput();
    if (!audio) return;
    const { ctx, out, now } = audio;

    [523.25, 783.99].forEach((freq, idx) => {
      const start = now + idx * 0.045;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.095, start + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.16);
      osc.connect(gain);
      gain.connect(out);
      osc.start(start);
      osc.stop(start + 0.17);
    });
  }

  public playUpgrade(): void {
    this.unlock();
    const audio = this.getOutput();
    if (!audio) return;
    const { ctx, out, now } = audio;

    [440, 554.37, 659.25, 880].forEach((freq, idx) => {
      const start = now + idx * 0.05;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.09, start + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.24);
      osc.connect(gain);
      gain.connect(out);
      osc.start(start);
      osc.stop(start + 0.26);
    });
  }

  public playRoundEnd(won: boolean): void {
    this.unlock();
    const audio = this.getOutput();
    if (!audio) return;
    const { ctx, out, now } = audio;

    const notes = won ? [392, 493.88, 587.33, 783.99] : [329.63, 293.66, 246.94];
    notes.forEach((freq, idx) => {
      const start = now + idx * 0.085;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.1, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.42);
      osc.connect(gain);
      gain.connect(out);
      osc.start(start);
      osc.stop(start + 0.45);
    });
  }
}

export const soundEngine = new ProceduralSoundEngine();
