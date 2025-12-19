import { Injectable, NgZone, signal } from '@angular/core';
import { Subject } from 'rxjs';

@Injectable({ providedIn: 'root' })
export class MicCaptureService {
  readonly running = signal(false);
  readonly level = signal(0);

  // audio frames pcm16 base64 (20ms)
  private frame$ = new Subject<string>();
  readonly frames$ = this.frame$.asObservable();

  private stream: MediaStream | null = null;
  private audioCtx: AudioContext | null = null;
  private srcNode: MediaStreamAudioSourceNode | null = null;
  private procNode: ScriptProcessorNode | null = null;
  private zeroGain: GainNode | null = null;

  private pcmQ: number[] = [];
  private lastLevelTs = 0;

  // ✅ ALINEADO con tu Node (MIC_SAMPLE_RATE=16000, frame 20ms)
  private readonly OUT_SR = 16000;
  private readonly FRAME_MS = 20;
  private readonly FRAME_SAMPLES = Math.floor((this.OUT_SR * this.FRAME_MS) / 1000); // 320

  constructor(private zone: NgZone) {}

  async start(): Promise<void> {
    if (this.running()) return;

    this.stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });

    this.audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
    if (this.audioCtx.state === 'suspended') await this.audioCtx.resume();

    this.srcNode = this.audioCtx.createMediaStreamSource(this.stream);

    // demo simple: ScriptProcessor
    const bufferSize = 4096;
    this.procNode = this.audioCtx.createScriptProcessor(bufferSize, 1, 1);

    // evitar que se oiga el mic directo
    this.zeroGain = this.audioCtx.createGain();
    this.zeroGain.gain.value = 0;

    this.srcNode.connect(this.procNode);
    this.procNode.connect(this.zeroGain);
    this.zeroGain.connect(this.audioCtx.destination);

    this.procNode.onaudioprocess = (ev) => this.onAudio(ev);

    this.zone.run(() => this.running.set(true));
  }

  async stop(): Promise<void> {
    if (!this.running()) return;

    this.zone.run(() => {
      this.running.set(false);
      this.level.set(0);
    });

    try {
      if (this.procNode) this.procNode.disconnect();
      if (this.srcNode) this.srcNode.disconnect();
      if (this.zeroGain) this.zeroGain.disconnect();
    } catch {}

    this.procNode = null;
    this.srcNode = null;
    this.zeroGain = null;

    if (this.stream) {
      for (const t of this.stream.getTracks()) t.stop();
      this.stream = null;
    }

    if (this.audioCtx) {
      await this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }

    this.pcmQ = [];
  }

  private onAudio(ev: AudioProcessingEvent) {
    // esto corre MUY seguido; no queremos CD excesivo
    if (!this.running()) return;

    const input = ev.inputBuffer.getChannelData(0);
    const inSr = ev.inputBuffer.sampleRate;

    // nivel RMS (throttle ~10fps)
    const now = performance.now();
    if (now - this.lastLevelTs > 100) {
      let sum = 0;
      for (let i = 0; i < input.length; i++) sum += input[i] * input[i];
      const rms = Math.sqrt(sum / input.length);
      const lvl = Math.min(100, Math.round(rms * 300));
      this.lastLevelTs = now;
      this.zone.run(() => this.level.set(lvl));
    }

    // resample a 16k
    const out = this.resampleLinear(input, inSr, this.OUT_SR);

    // float -> pcm16
    for (let i = 0; i < out.length; i++) {
      let s = out[i];
      if (s > 1) s = 1;
      if (s < -1) s = -1;
      const i16 = s < 0 ? Math.round(s * 32768) : Math.round(s * 32767);
      this.pcmQ.push(i16);
    }

    // frames 20ms
    while (this.pcmQ.length >= this.FRAME_SAMPLES) {
      const frame = this.pcmQ.splice(0, this.FRAME_SAMPLES);
      const bytes = this.int16ToBytes(frame);
      const b64 = this.bytesToBase64(bytes);
      this.frame$.next(b64);
    }
  }

  private resampleLinear(input: Float32Array, inSr: number, outSr: number): Float32Array {
    if (inSr === outSr) return input;

    const ratio = inSr / outSr;
    const outLen = Math.floor(input.length / ratio);
    const out = new Float32Array(outLen);

    let pos = 0;
    for (let i = 0; i < outLen; i++) {
      const idx = Math.floor(pos);
      const frac = pos - idx;
      const a = input[idx] ?? 0;
      const b = input[idx + 1] ?? a;
      out[i] = a + (b - a) * frac;
      pos += ratio;
    }
    return out;
  }

  private int16ToBytes(frame: number[]): Uint8Array {
    const ab = new ArrayBuffer(frame.length * 2);
    const dv = new DataView(ab);
    for (let i = 0; i < frame.length; i++) dv.setInt16(i * 2, frame[i], true);
    return new Uint8Array(ab);
  }

  private bytesToBase64(bytes: Uint8Array): string {
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }
}
