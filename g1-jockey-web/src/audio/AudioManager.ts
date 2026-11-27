import { CrowdSounds } from './CrowdSounds';
import { playHoof } from './HorseSounds';
import { crowdLevel, footfallsBetween, hoofGain } from './RaceSounds';

/**
 * Race audio (spec §1, §2 audio/): hoofbeats of the player's horse on its
 * stride phase (the rhythm can be heard as well as seen), a crowd that swells
 * in the straight, and a start bell. Web Audio only, synthesised sounds.
 * Reads simulation values; never affects the race.
 */
export class AudioManager {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private crowd: CrowdSounds | null = null;
  private prevPhase = 0;
  muted = false;

  /** Must be called from a user gesture (browser autoplay rules). Returns false if audio is unavailable. */
  start(): boolean {
    if (this.ctx) return true;
    const Ctor = (globalThis as { AudioContext?: typeof AudioContext }).AudioContext;
    if (!Ctor) return false;
    this.ctx = new Ctor();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.8;
    this.master.connect(this.ctx.destination);
    this.crowd = new CrowdSounds(this.ctx, this.master);
    return true;
  }

  setMuted(m: boolean): void {
    this.muted = m;
    if (this.ctx && this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.8, this.ctx.currentTime, 0.05);
  }

  startBell(): void {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const t = ctx.currentTime;
    for (const f of [880, 1320]) {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = f;
      g.gain.setValueAtTime(0.2, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 1.2);
      o.connect(g).connect(this.master);
      o.start(t);
      o.stop(t + 1.3);
    }
  }

  /** Call once per rendered frame with the player's horse values. */
  frame(v: { phase: number; speed: number; remaining: number; finished: boolean; dirt: boolean }): void {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const n = v.speed > 0.5 ? footfallsBetween(this.prevPhase, v.phase) : 0;
    for (let i = 0; i < n; i++) playHoof(ctx, this.master, hoofGain(v.speed), v.dirt);
    this.prevPhase = v.phase;
    this.crowd?.setLevel(crowdLevel(v.remaining, v.finished), ctx);
  }

  dispose(): void {
    this.crowd?.stop();
    void this.ctx?.close();
    this.ctx = null;
    this.master = null;
    this.crowd = null;
  }
}
