/**
 * Lightweight zero-asset Web Audio API synthesizer for Cybernetic NOC telemetry feedback (F8).
 * Disabled by default; only initializes AudioContext upon explicit user opt-in gesture.
 */
class NocAudioEngine {
  private ctx: AudioContext | null = null;
  private enabled = false;

  public isEnabled(): boolean {
    return this.enabled;
  }

  public setEnabled(next: boolean): void {
    this.enabled = next;
    if (next && typeof window !== "undefined") {
      this.ensureContext();
      this.playTone(587.33, 880, 0.09, "sine", 0.045);
    }
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === "undefined") return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === "suspended") {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  private playTone(
    freqStart: number,
    freqEnd: number,
    durationSec: number,
    type: OscillatorType = "sine",
    gainPeak = 0.045
  ): void {
    if (!this.enabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, now);
    osc.frequency.exponentialRampToValueAtTime(
      Math.max(40, freqEnd),
      now + durationSec
    );

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.014);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + durationSec + 0.015);
  }

  public playSelectHub(tbps = 120): void {
    const base = 440 + Math.min(360, tbps * 0.65);
    this.playTone(base, base * 1.25, 0.11, "sine", 0.04);
  }

  public playSelectCorridor(rttMs = 80): void {
    const base = Math.max(260, 680 - rttMs * 1.6);
    this.playTone(base * 0.85, base * 1.15, 0.14, "triangle", 0.042);
  }

  public playFaultAlert(): void {
    this.playTone(310, 165, 0.24, "sawtooth", 0.038);
  }

  public playRestoreChime(): void {
    this.playTone(440, 740, 0.16, "sine", 0.042);
  }

  public playPacketRaceLaunch(): void {
    this.playTone(520, 1180, 0.18, "sine", 0.045);
  }
}

export const nocAudio = new NocAudioEngine();
