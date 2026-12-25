import { Component, ElementRef, EventEmitter, Input, OnChanges, Output, inject } from '@angular/core';
import { environment } from '../../environments/environment';
import { AssetPreloaderService } from '../services/asset_preloader_service';
import { GameInteractionService } from '../services/game_interaction_service';
import { CardPlacement } from './board_layout';
import { buildCardTransform, decomposeCardTransform, rectCenterToStagePercent } from './transform_math';

/** Visual highlight state of a board card, kept from the former `CardImage` API. */
export type BoardCardHighlight = 'none' | 'disabled' | 'selectable' | 'selected';

/** Options for a card placement animation. */
export interface CardAnimationOptions {
  duration: number;
  easing?: string;
  onComplete?: () => void;
}

/**
 * A single card on the game board: an optionally cropped card face with pile
 * depth and glow layers, positioned in stage-relative percent coordinates and
 * rendered with a CSS 3D tilt. Movement animations use the Web Animations API
 * on the composited `transform` property only.
 *
 * `mask-image` and clipping stay on the inner face element so no
 * `transform-style: preserve-3d` context is needed, which Safari/iOS WKWebView
 * would flatten otherwise.
 */
@Component({
  selector: 'app-board-card',
  template: `
    <div
      class="board-card"
      [class.placed]="placed"
      [class.highlight-disabled]="highlight === 'disabled'"
      [class.highlight-selectable]="highlight === 'selectable'"
      [class.highlight-selected]="highlight === 'selected'"
      [class.inactive]="!interactive"
    >
      @if (pileSize > 0) {
        <img class="card-pile" [src]="pileUrl" alt="" crossorigin="anonymous" />
      }
      <span class="card-glow" aria-hidden="true"></span>
      <img
        class="card-face"
        [src]="faceUrl"
        alt=""
        crossorigin="anonymous"
        (pointerdown)="onPointerDown($event)"
        (pointerenter)="cardPointerEnter.emit()"
        (pointerleave)="onPointerLeave()"
        (contextmenu)="onContextMenu($event)"
        (pointermove)="onPointerMove($event)"
      />
    </div>
  `,
  styles: `
    :host {
      display: block;
    }
    .board-card {
      position: absolute;
      left: 0;
      top: 0;
      width: var(--oc-card-width);
      height: var(--oc-card-height);
      perspective: 2400px;
      visibility: hidden;
      pointer-events: none;
      transform: translate3d(-200cqw, 0, 0);
    }
    .board-card.placed {
      visibility: visible;
    }
    .card-pile,
    .card-glow,
    .card-face {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      pointer-events: none;
    }
    .card-face {
      mask-image: var(--oc-face-mask);
      mask-size: 100% 100%;
      pointer-events: auto;
    }
    .board-card.inactive .card-face {
      pointer-events: none;
    }
    .card-glow {
      opacity: 0;
      mask-image: var(--oc-glow-mask);
      mask-size: 100% 100%;
      background-color: var(--oc-glow-color, #ffffff);
    }
    .board-card.highlight-selectable .card-glow {
      opacity: var(--oc-alpha-normal);
      --oc-glow-color: var(--oc-color-neutral);
    }
    .board-card.highlight-selected .card-glow {
      opacity: var(--oc-alpha-normal);
      --oc-glow-color: var(--oc-color-opponent);
    }
    .board-card.highlight-disabled .card-face {
      filter: brightness(0.4);
    }
  `
})
export class BoardCardComponent implements OnChanges {
  @Input() cardId!: number;
  /** Cropped stack cards use the small mask and glow variants. */
  @Input() cropped = false;
  @Input() ownedByPlayer = true;
  /** Pile depth visual index (1-4) or 0 for no pile. */
  @Input() pileSize = 0;
  @Input() highlight: BoardCardHighlight = 'none';
  /** Whether the card face receives pointer events at all. */
  @Input() interactive = true;
  /** Whether right-click opens the zoomed card preview. */
  @Input() enableZoom = false;
  /** Initial placement applied on the first change detection cycle. */
  @Input() initialPlacement?: CardPlacement;

  @Output() readonly cardClick = new EventEmitter<void>();
  @Output() readonly cardPointerEnter = new EventEmitter<void>();
  @Output() readonly cardPointerLeave = new EventEmitter<void>();

  protected readonly assetPreloader = inject(AssetPreloaderService);
  protected readonly interaction = inject(GameInteractionService);

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  protected placement?: CardPlacement;
  protected placed = false;
  private animation?: Animation;

  /** Asset URL of the card face image. */
  get faceUrl(): string {
    return this.assetPreloader.getCardImageUrl(this.cardId);
  }

  /** Asset URL of the pile depth image under the card. */
  get pileUrl(): string {
    return this.assetPreloader.getCardUtilUrl(`pile_${this.pileSize}`);
  }

  /** Asset URL of the card face cutout mask. */
  get maskUrl(): string {
    return this.assetPreloader.getCardUtilUrl(this.cropped ? 'mask_small' : 'mask');
  }

  /** Asset URL of the card glow overlay mask. */
  get glowUrl(): string {
    return this.assetPreloader.getCardUtilUrl(this.cropped ? 'glow_small' : 'glow');
  }

  ngOnChanges(): void {
    this.applyMaskStyles();
    if (!this.placed && this.initialPlacement) {
      this.applyPlacement(this.initialPlacement);
    }
  }

  /**
   * Returns the card's current placement: the last committed target, or the
   * interpolated mid-flight placement recovered from the DOM while an
   * animation is running.
   */
  getPlacement(): CardPlacement {
    if (this.animation && this.animation.playState != 'finished') {
      return this.recoverPlacement();
    }
    return this.placement ?? { position: { x: 0, y: 0 }, scale: 1, tilt: 0, angle: 0, depth: 0 };
  }

  /**
   * Returns the absolutely positioned card element, used by pile components
   * to measure their stage position from live DOM bounds.
   */
  getCardElement(): HTMLElement {
    return this.host.nativeElement.firstElementChild as HTMLElement;
  }

  /**
   * Immediately applies a placement without animation.
   */
  applyPlacement(placement: CardPlacement): void {
    this.animation?.cancel();
    this.animation = undefined;
    this.placement = placement;
    this.placed = true;
    const card = this.host.nativeElement.firstElementChild as HTMLElement;
    card.style.transform = buildCardTransform(
      placement.position,
      placement.scale,
      placement.tilt,
      placement.angle
    );
    card.style.zIndex = String(placement.depth);
  }

  /**
   * Animates the card to the given placement with the Web Animations API,
   * interpolating `transform` (and thereby position, scale, tilt, and angle)
   * from the current mid-flight placement.
   */
  animateTo(placement: CardPlacement, options: CardAnimationOptions): void {
    const from = this.getPlacement();
    const next: CardPlacement = { ...placement, depth: placement.depth ?? from.depth };
    this.animation?.cancel();
    this.animation = undefined;
    if (options.duration <= 0) {
      this.applyPlacement(next);
      options.onComplete?.();
      return;
    }
    const card = this.host.nativeElement.firstElementChild as HTMLElement;
    this.placed = true;
    const animation = card.animate(
      [
        { transform: buildCardTransform(from.position, from.scale, from.tilt, from.angle) },
        { transform: buildCardTransform(next.position, next.scale, next.tilt, next.angle) }
      ],
      { duration: options.duration, easing: options.easing ?? 'ease', fill: 'forwards' }
    );
    this.animation = animation;
    card.style.zIndex = String(next.depth);
    // The `finished` promise drives the commit; the `finish` event would work
    // in the browser as well, but Chromium does not dispatch it in the test
    // environment. A superseding animation cancels this one and rejects the
    // promise, so the superseding animation owns the placement state.
    animation.finished
      .then(() => {
        if (this.animation === animation) {
          this.animation = undefined;
          this.applyPlacement(next);
          options.onComplete?.();
        }
        // Clear the forwards fill so the committed style transform takes over.
        animation.cancel();
      })
      .catch(err => {
        // Deliberate degradation: the flight was cancelled (superseded or
        // destroyed), so no commit happens and no onComplete runs.
        if (environment.stage !== 'production') {
          console.warn(`Board card flight animation was cancelled: ${err}`);
        }
      });
  }

  /**
   * Recovers the interpolated placement while an animation is in flight,
   * computed from the element's bounding rect and transform matrix.
   */
  protected recoverPlacement(): CardPlacement {
    if (!this.placement) {
      return { position: { x: 0, y: 0 }, scale: 1, tilt: 0, angle: 0, depth: 0 };
    }
    if (!this.animation || this.animation.playState == 'finished') {
      return this.placement;
    }
    try {
      const card = this.host.nativeElement.firstElementChild as HTMLElement;
      const stageRect = this.stageRect();
      const position = rectCenterToStagePercent(card.getBoundingClientRect(), stageRect);
      const computed = getComputedStyle(card).transform;
      const decomposed = decomposeCardTransform(new DOMMatrix(computed == 'none' ? undefined : computed));
      return {
        position,
        scale: decomposed.scale,
        tilt: decomposed.tiltDeg,
        angle: decomposed.angleDeg,
        depth: this.placement.depth
      };
    } catch (err) {
      // Mid-flight recovery is a visual polish fallback; the last committed
      // placement is an acceptable degradation if the DOM is not measurable.
      if (environment.stage !== 'production') {
        console.warn(`Failed to recover mid-flight card placement: ${err}`);
      }
      return this.placement;
    }
  }

  /** Emits the card click on the primary (left) pointer button. */
  protected onPointerDown(event: PointerEvent): void {
    if (!this.interactive) return;
    if (event.button == 0) {
      this.cardClick.emit();
    }
  }

  /** Opens the zoomed card preview on right-click and keeps it at the pointer. */
  protected onContextMenu(event: MouseEvent): void {
    if (!this.enableZoom || !this.interactive) return;
    event.preventDefault();
    const percent = this.percentFromPoint(event.clientX, event.clientY);
    this.interaction.toggleZoomCard(this.cardId, percent.x, percent.y);
  }

  /** Moves the zoomed card preview with the pointer. */
  protected onPointerMove(event: PointerEvent): void {
    if (!this.enableZoom || !this.interactive) return;
    const percent = this.percentFromPoint(event.clientX, event.clientY);
    this.interaction.updateZoomCardPosition(percent.x, percent.y);
  }

  /** Hides the zoomed card preview when the pointer leaves the card. */
  protected onPointerLeave(): void {
    this.cardPointerLeave.emit();
    if (!this.enableZoom || !this.interactive) return;
    this.interaction.hideZoomCard();
  }

  private applyMaskStyles(): void {
    const host = this.host.nativeElement;
    host.style.setProperty('--oc-face-mask', `url(${this.maskUrl})`);
    host.style.setProperty('--oc-glow-mask', `url(${this.glowUrl})`);
  }

  /** Stage rect for percent conversions; components without a board ancestor fall back to the viewport. */
  protected stageRect(): DOMRect {
    const board = this.host.nativeElement.closest('app-board');
    if (board) return board.getBoundingClientRect();
    return new DOMRect(0, 0, globalThis.innerWidth || 1, globalThis.innerHeight || 1);
  }

  /** Converts a viewport point into stage-relative percentages. */
  protected percentFromPoint(clientX: number, clientY: number): { x: number; y: number } {
    const rect = this.stageRect();
    return {
      x: ((clientX - rect.left) / (rect.width || 1)) * 100,
      y: ((clientY - rect.top) / (rect.height || 1)) * 100
    };
  }
}
