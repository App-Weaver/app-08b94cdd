import type { NozzleType } from "./game-data";

export class WashAudioEngine {
  private ctx: AudioContext | null = null;
  private noiseSource: AudioBufferSourceNode | null = null;
  private filter: BiquadFilterNode | null = null;
  private sprayGain: GainNode | null = null;
  private masterGain: GainNode | null = null;
  private muted = false;
  private spraying = false;
  private currentNozzle: NozzleType = "fan";
  private lastBreakthroughAt = 0;

  private ensureContext(): AudioContext | null {
    if (typeof window === "undefined") return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.85;
      this.masterGain.connect(this.ctx.destination);

      // Build looping filtered white-noise spray generator
      const sampleRate = this.ctx.sampleRate;
      const bufferLen = sampleRate * 2;
      const buffer = this.ctx.createBuffer(1, bufferLen, sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < bufferLen; i++) {
        data[i] = Math.random() * 2 - 1;
      }

      this.noiseSource = this.ctx.createBufferSource();
      this.noiseSource.buffer = buffer;
      this.noiseSource.loop = true;

      this.filter = this.ctx.createBiquadFilter();
      this.filter.type = "bandpass";
      this.filter.frequency.value = 1400;
      this.filter.Q.value = 0.9;

      this.sprayGain = this.ctx.createGain();
      this.sprayGain.gain.value = 0;

      this.noiseSource.connect(this.filter);
      this.filter.connect(this.sprayGain);
      this.sprayGain.connect(this.masterGain);
      this.noiseSource.start();
    }

    if (this.ctx.state === "suspended") {
      void this.ctx.resume();
    }

    return this.ctx;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.85, this.ctx.currentTime, 0.03);
    }
  }

  public setSprayState(active: boolean, nozzle: NozzleType, cleaningIntensity = 0): void {
    this.spraying = active;
    this.currentNozzle = nozzle;
    if (this.muted && !active) return;

    const ctx = this.ensureContext();
    if (!ctx || !this.sprayGain || !this.filter) return;

    const now = ctx.currentTime;
    if (!active) {
      this.sprayGain.gain.setTargetAtTime(0, now, 0.04);
      return;
    }

    const baseFreq = nozzle === "narrow" ? 2650 : nozzle === "soap" ? 860 : 1280;
    const freqBoost = Math.min(900, cleaningIntensity * 650);
    const targetQ = nozzle === "narrow" ? 2.1 : nozzle === "soap" ? 1.2 : 0.75;
    const targetGain = nozzle === "narrow" ? 0.16 : nozzle === "soap" ? 0.11 : 0.13;

    this.filter.frequency.setTargetAtTime(baseFreq + freqBoost, now, 0.05);
    this.filter.Q.setTargetAtTime(targetQ, now, 0.05);
    this.sprayGain.gain.setTargetAtTime(targetGain, now, 0.03);
  }

  public playNozzleClick(nozzle: NozzleType): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "triangle";
    const startFreq = nozzle === "narrow" ? 620 : nozzle === "soap" ? 340 : 420;
    const endFreq = nozzle === "narrow" ? 980 : nozzle === "soap" ? 540 : 300;
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(endFreq, now + 0.06);

    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.075);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.08);

    if (this.spraying) {
      this.setSprayState(true, nozzle, 0.2);
    }
  }

  public playBreakthrough(): void {
    if (this.muted) return;
    const nowMs = performance.now();
    if (nowMs - this.lastBreakthroughAt < 130) return;
    this.lastBreakthroughAt = nowMs;

    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(520 + Math.random() * 140, now);
    osc.frequency.exponentialRampToValueAtTime(880, now + 0.045);

    gain.gain.setValueAtTime(0.07, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  public playMilestone(stepIndex: number): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;

    // Ascending +2 semitones per milestone (25%, 50%, 75%, 90%)
    const baseMidi = 64 + stepIndex * 2;
    const freq = 440 * Math.pow(2, (baseMidi - 69) / 12);
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(freq * 1.25, now + 0.14);

    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.25);
  }

  public playPing(): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(880, now);
    osc.frequency.exponentialRampToValueAtTime(1320, now + 0.12);

    gain.gain.setValueAtTime(0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.24);
  }

  public playJobComplete(): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;

    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    const now = ctx.currentTime;

    notes.forEach((freq, idx) => {
      const start = now + idx * 0.075;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = idx === notes.length - 1 ? "triangle" : "sine";
      osc.frequency.setValueAtTime(freq, start);

      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.18, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.42);

      osc.connect(gain);
      gain.connect(this.masterGain!);
      osc.start(start);
      osc.stop(start + 0.45);
    });
  }

  public destroy(): void {
    if (this.noiseSource) {
      try {
        this.noiseSource.stop();
      } catch {
        // ignore
      }
      this.noiseSource = null;
    }
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
