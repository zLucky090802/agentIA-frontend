import { Component, inject, OnDestroy } from '@angular/core';
import { VoiceDemoFacade } from '../../services/voice-demo.facade.js';
@Component({
  selector: 'app-home-page',
  imports: [],
  templateUrl: './home-page.html',
  styleUrl: './home-page.css',
})
export class HomePage implements OnDestroy{
  facade = inject(VoiceDemoFacade);

  ngOnDestroy() {
    // por seguridad, apaga todo si cierras la app
    if (this.facade.micOn()) void this.facade.toggleMic();
  }
}
