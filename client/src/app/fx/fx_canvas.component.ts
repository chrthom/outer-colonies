import { AfterViewInit, Component, ElementRef, OnDestroy, ViewChild, inject } from '@angular/core';
import { environment } from '../../environments/environment';
import { AssetPreloaderService } from '../services/asset_preloader_service';
import { FxService } from './fx_service';

/**
 * Non-interactive HTML5 canvas pair rendering the space background behind the
 * board and the particle FX overlay above it (both `pointer-events: none`).
 *
 * The background canvas shows stars, sun, rings, orbs, and vessels; the overlay
 * canvas shows ADD-blended attack and game over flare bursts. Both are driven
 * by the `FxService` render loop and sized via a `ResizeObserver`.
 */
@Component({
  selector: 'app-fx-canvas',
  template: `
    <canvas #backgroundCanvas class="fx-canvas fx-background"></canvas>
    <canvas #overlayCanvas class="fx-canvas fx-overlay"></canvas>
  `,
  styles: `
    :host {
      position: absolute;
      inset: 0;
      pointer-events: none;
    }
    .fx-canvas {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      pointer-events: none;
    }
    // The host stays free of a z-index so both canvases join the stage's
    // stacking context: the background renders behind the board (z-index 1)
    // and the overlay above it (z-index 2).
    .fx-background {
      z-index: 0;
    }
    .fx-overlay {
      z-index: 2;
    }
  `
})
export class FxCanvasComponent implements AfterViewInit, OnDestroy {
  @ViewChild('backgroundCanvas') private backgroundCanvas?: ElementRef<HTMLCanvasElement>;
  @ViewChild('overlayCanvas') private overlayCanvas?: ElementRef<HTMLCanvasElement>;

  private readonly fxService = inject(FxService);
  private readonly assetPreloader = inject(AssetPreloaderService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private resizeObserver?: ResizeObserver;
  private dprMedia?: MediaQueryList;
  private readonly dprListener = () => this.onDevicePixelRatioChange();
  private detached = false;

  ngAfterViewInit(): void {
    void this.setup();
  }

  ngOnDestroy(): void {
    this.detached = true;
    this.resizeObserver?.disconnect();
    this.resizeObserver = undefined;
    if (this.dprMedia) {
      this.dprMedia.removeEventListener('change', this.dprListener);
      this.dprMedia = undefined;
    }
    this.fxService.detach();
  }

  private async setup(): Promise<void> {
    try {
      await this.assetPreloader.preloadRequired();
      if (this.detached || !this.backgroundCanvas || !this.overlayCanvas) return;
      const background = this.backgroundCanvas.nativeElement.getContext('2d');
      const overlay = this.overlayCanvas.nativeElement.getContext('2d');
      if (!background || !overlay) {
        // Like a preload failure below, a missing 2D context kills only the
        // cosmetic FX subsystem; log it on non-production stages.
        if (environment.stage !== 'production') {
          console.warn('Failed to initialize FX canvas: 2D context unavailable');
        }
        return;
      }
      this.observeResize();
      this.fxService.attach(
        { background, overlay },
        this.host.nativeElement.clientWidth || 1,
        this.host.nativeElement.clientHeight || 1,
        globalThis.devicePixelRatio || 1
      );
      // Shared background, board, icon, and UI assets load in the background
      // without blocking the matchmaking view.
      void this.assetPreloader.preloadCommon();
    } catch (err) {
      // A missing cosmetic FX background is non-fatal and must not spam the
      // browser console in production.
      if (environment.stage !== 'production') {
        console.warn(`Failed to initialize FX canvas: ${err}`);
      }
    }
  }

  private observeResize(): void {
    this.resizeObserver?.disconnect();
    this.resizeObserver = new ResizeObserver(entries => {
      const entry = entries[entries.length - 1];
      const size = entry?.contentRect;
      if (!size || size.width == 0 || size.height == 0) return;
      this.applySize(size.width, size.height);
    });
    this.resizeObserver.observe(this.host.nativeElement);
    this.watchDevicePixelRatio();
  }

  /**
   * Re-sizes the canvases when the window moves to a monitor with a different
   * devicePixelRatio: the ResizeObserver only fires on CSS-pixel size changes,
   * so a ratio change alone would leave the backing store scaled by the stale
   * ratio. The media query is re-armed for each new ratio.
   */
  private watchDevicePixelRatio(): void {
    const dpr = globalThis.devicePixelRatio || 1;
    this.dprMedia = globalThis.matchMedia(`(resolution: ${dpr}dppx)`);
    this.dprMedia.addEventListener('change', this.dprListener, { once: true });
  }

  private onDevicePixelRatioChange(): void {
    this.watchDevicePixelRatio();
    this.applySize(this.host.nativeElement.clientWidth || 1, this.host.nativeElement.clientHeight || 1);
  }

  private applySize(width: number, height: number): void {
    this.fxService.resize(width, height, globalThis.devicePixelRatio || 1);
  }
}
