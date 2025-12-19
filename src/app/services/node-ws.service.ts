import { Injectable, NgZone, signal } from '@angular/core';
import { Subject } from 'rxjs';

type ServerMsg =
  | { type: 'ready'; mode?: string; sample_rate?: number; frame_ms?: number }
  | { type: 'audio'; format?: string; sample_rate?: number; audio: string }
  | any;

@Injectable({ providedIn: 'root' })
export class NodeWsService {
  readonly connected = signal(false);
  readonly status = signal('WS: disconnected');

  private ws: WebSocket | null = null;

  private botAudio$ = new Subject<{ b64: string; sampleRate: number }>();
  readonly botAudioStream$ = this.botAudio$.asObservable();

  constructor(private zone: NgZone) {}

  async connect(url = 'ws://localhost:3001'): Promise<void> {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) return;

    this.zone.run(() => this.status.set(`WS: connecting ${url}...`));

    this.ws = new WebSocket(url);

    this.ws.onopen = () => {
      this.zone.run(() => {
        this.connected.set(true);
        this.status.set('WS: connected');
      });
    };

    this.ws.onclose = () => {
      this.zone.run(() => {
        this.connected.set(false);
        this.status.set('WS: closed');
      });
    };

    this.ws.onerror = () => {
      this.zone.run(() => this.status.set('WS: error'));
    };

    this.ws.onmessage = (ev) => {
      let msg: ServerMsg;
      try { msg = JSON.parse(ev.data); } catch { return; }

      if (msg.type === 'ready') {
        const sr = msg.sample_rate ?? 16000;
        const fm = msg.frame_ms ?? 20;
        this.zone.run(() => this.status.set(`WS: ready • sr=${sr} • frame=${fm}ms`));
        return;
      }

      if (msg.type === 'audio' && typeof msg.audio === 'string') {
        const sr = Number(msg.sample_rate) || 16000;
        this.botAudio$.next({ b64: msg.audio, sampleRate: sr });
      }
    };

    await new Promise<void>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('WS timeout')), 3000);
      this.ws!.addEventListener('open', () => { clearTimeout(t); resolve(); }, { once: true });
      this.ws!.addEventListener('error', () => { clearTimeout(t); reject(new Error('WS error')); }, { once: true });
    });
  }

  sendMicAudio(b64pcm16: string) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({ type: 'audio', audio: b64pcm16 }));
  }

  sendStopBot() {
    // (Opcional) si decides manejarlo en Node
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({ type: 'stop' }));
  }

  close() {
    try {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify({ type: 'close' }));
      }
    } catch {}
    try { this.ws?.close(); } catch {}
    this.ws = null;
  }
}
