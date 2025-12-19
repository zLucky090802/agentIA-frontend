import { Injectable, inject, signal } from '@angular/core';
import { Subscription } from 'rxjs';
import { MicCaptureService } from './mic-capture.service';
import { NodeWsService } from './node-ws.service';
import { PlaybackService } from './playback.service';

@Injectable({ providedIn: 'root' })
export class VoiceDemoFacade {
  // ✅ Inyección segura en propiedades (evita "used before initialization")
  private readonly mic = inject(MicCaptureService);
  private readonly node = inject(NodeWsService);
  private readonly playback = inject(PlaybackService);

  readonly busy = signal(false);
  readonly status = signal('Idle');

  // ✅ expuestos para UI (ya existen porque inject() corre antes del uso)
  readonly micOn = this.mic.running;
  readonly level = this.mic.level;
  readonly connected = this.node.connected;
  readonly botSpeaking = this.playback.botSpeaking;

  private sub = new Subscription();

  async toggleMic() {
    if (this.busy()) return;
    this.busy.set(true);

    try {
      if (!this.micOn()) await this.start();
      else await this.stop();
    } catch (e: any) {
      this.status.set(`Error: ${e?.message || e}`);
      await this.stop().catch(() => {});
    } finally {
      this.busy.set(false);
    }
  }

  stopBotAudio() {
    this.playback.stopBotAudio();
    // opcional: avisar al backend si lo implementas
    // this.node.sendStopBot();
  }

  private async start() {
    this.status.set('Connecting to Node WS...');
    await this.node.connect('ws://localhost:3001');
    this.status.set(this.node.status());

    // recibir audio del bot
    this.sub.add(
      this.node.botAudioStream$.subscribe(({ b64, sampleRate }) => {
        void this.playback.playPcm16Base64(b64, sampleRate);
      })
    );

    // capturar mic y mandar frames
    await this.mic.start();
    this.sub.add(
      this.mic.frames$.subscribe((frameB64) => {
        this.node.sendMicAudio(frameB64);
      })
    );

    this.status.set('Mic ON • Streaming to Node:3001');
  }

  private async stop() {
    this.status.set('Stopping...');

    this.sub.unsubscribe();
    this.sub = new Subscription();

    await this.mic.stop().catch(() => {});
    this.node.close();
    await this.playback.shutdown().catch(() => {});

    this.status.set('Idle');
  }
}
