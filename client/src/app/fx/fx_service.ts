import { Injectable, NgZone, OnDestroy, inject } from '@angular/core';
import { Subscription, merge } from 'rxjs';
import { ClientAttack } from '@shared/interfaces/client_state';
import { AssetPreloaderService } from '../services/asset_preloader_service';
import { GameInteractionService } from '../services/game_interaction_service';
import { GameSessionService } from '../services/game_session_service';
import { FxLayers, FxRenderer, defaultFxRuntime } from './fx_renderer';

/**
 * Angular service owning the Canvas 2D FX renderer lifecycle: it attaches the
 * renderer to the FX canvases, mirrors game session state into background
 * ring/orb transitions, and exposes the attack and game over particle bursts
 * to the board.
 */
@Injectable({ providedIn: 'root' })
export class FxService implements OnDestroy {
  private readonly assetPreloader = inject(AssetPreloaderService);
  private readonly gameSession = inject(GameSessionService);
  private readonly interaction = inject(GameInteractionService);
  private readonly zone = inject(NgZone);
  private readonly subscriptions = new Subscription();
  private renderer?: FxRenderer;

  constructor() {
    this.subscriptions.add(
      // Leaving the match resets the background to stars and sun via
      // `setGameMode(false)`; no additional state application is needed.
      this.gameSession.active$.subscribe(active => this.renderer?.setGameMode(active))
    );
    this.subscriptions.add(
      merge(this.gameSession.syncViewStep$, this.interaction.viewChanged$).subscribe(() => {
        this.renderer?.updateGameState(this.gameSession.state);
      })
    );
    this.subscriptions.add(
      this.gameSession.gameOverResult$.subscribe(result => {
        if (result) this.renderer?.gameOverBurst(result.won);
      })
    );
  }

  /** Whether the FX renderer is attached and its render loop is running. */
  get isAttached(): boolean {
    return this.renderer?.isRunning ?? false;
  }

  /**
   * Attaches the renderer to the given canvas layers, sizes them, and starts
   * the render loop. Re-attaching replaces the previous renderer.
   */
  attach(layers: FxLayers, width: number, height: number, dpr: number): void {
    this.detach();
    // The render loop never touches Angular state; running it outside the
    // zone keeps every animation frame from ticking the whole component tree.
    this.zone.runOutsideAngular(() => {
      this.renderer = new FxRenderer(layers, key => this.assetPreloader.getImage(key), defaultFxRuntime);
      this.renderer.resize(width, height, dpr);
      this.renderer.setGameMode(this.gameSession.active);
      this.renderer.start();
    });
  }

  /** Resizes both canvas layers after viewport changes. */
  resize(width: number, height: number, dpr: number): void {
    this.renderer?.resize(width, height, dpr);
  }

  /** Stops the render loop and releases the renderer. */
  detach(): void {
    this.renderer?.stop();
    this.renderer = undefined;
  }

  /**
   * Spawns the attack flare burst at a board position given in stage
   * percentages, converting them to canvas fractions.
   */
  burstAt(xPercent: number, yPercent: number, attack: ClientAttack): void {
    this.renderer?.burst(xPercent / 100, yPercent / 100, attack);
  }

  ngOnDestroy(): void {
    this.subscriptions.unsubscribe();
    this.detach();
  }
}
