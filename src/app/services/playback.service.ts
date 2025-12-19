import { Injectable, NgZone, signal } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class PlaybackService {
  readonly botSpeaking = signal(false);

  private audioCtx: AudioContext | null = null;
  private playAt = 0;

  private activeSources: AudioBufferSourceNode[] = [];

  constructor(private zone: NgZone) {}

  async ensureCtx(): Promise<AudioContext> {
    if (!this.audioCtx) {
      this.audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
      if (this.audioCtx.state === 'suspended') await this.audioCtx.resume();
      this.playAt = this.audioCtx.currentTime;
    }
    return this.audioCtx;
  }

  async playPcm16Base64(b64: string, sampleRate: number) {
    const ctx = await this.ensureCtx();

    const bytes = this.base64ToBytes(b64);
    const i16 = new Int16Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.byteLength / 2));

    const f32 = new Float32Array(i16.length);
    for (let i = 0; i < i16.length; i++) f32[i] = i16[i] / 32768;

    const buf = ctx.createBuffer(1, f32.length, sampleRate);
    buf.copyToChannel(f32, 0);

    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);

    this.activeSources.push(src);
    this.zone.run(() => this.botSpeaking.set(true));

    src.onended = () => {
      this.activeSources = this.activeSources.filter((x) => x !== src);
      if (this.activeSources.length === 0) {
        this.zone.run(() => this.botSpeaking.set(false));
      }
    };

    const now = ctx.currentTime;
    const startAt = Math.max(now + 0.02, this.playAt);
    src.start(startAt);
    this.playAt = startAt + buf.duration;
  }

  stopBotAudio() {
    if (!this.audioCtx) return;

    for (const s of this.activeSources) {
      try { s.stop(); } catch {}
      try { s.disconnect(); } catch {}
    }
    this.activeSources = [];
    this.zone.run(() => this.botSpeaking.set(false));
    this.playAt = this.audioCtx.currentTime;
  }

  async shutdown() {
    this.stopBotAudio();
    if (this.audioCtx) {
      await this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
  }

  private base64ToBytes(b64: string): Uint8Array {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
}
