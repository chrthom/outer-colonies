import { Component, Input, ViewChild, inject } from '@angular/core';
import { constants } from '@shared/config/constants';
import { AssetPreloaderService } from '../services/asset_preloader_service';
import { PILE_POSITIONS } from './board_layout';
import { BoardCardComponent } from './board_card.component';
import { ValueIndicatorComponent } from './value_indicator.component';
import { pileIndicatorPosition, pilePlacement, pileSizeFor } from './deck_pile.component';
import { rectCenterToStagePercent } from './transform_math';

/**
 * The discard pile of one player: hidden while empty, otherwise showing the
 * top discarded card face with a counter of discarded cards. The top card
 * supports the right-click zoom preview.
 */
@Component({
  selector: 'app-discard-pile',
  imports: [BoardCardComponent, ValueIndicatorComponent],
  template: `
    @if (topCardId !== cardBackId) {
      <app-board-card
        #card
        [cardId]="topCardId"
        [ownedByPlayer]="ownedByPlayer"
        [pileSize]="pileSize"
        [initialPlacement]="placement"
        [interactive]="true"
        [enableZoom]="true"
      />
      <app-value-indicator [value]="cardCount" [critical]="false" [position]="indicatorPosition" />
    }
  `,
  styles: `
    :host {
      display: block;
      pointer-events: none;
    }
  `
})
export class DiscardPileComponent {
  @Input() ownedByPlayer!: boolean;
  /** Card id shown on top of the pile; the card back side hides the pile. */
  @Input() topCardId!: number;
  /** Number of cards on the pile. */
  @Input() cardCount!: number;

  @ViewChild('card') private card?: BoardCardComponent;

  protected readonly assetPreloader = inject(AssetPreloaderService);

  protected readonly cardBackId = constants.cardBackSideID;

  /** Pile depth visual (1-4) for the discard pile size. */
  protected get pileSize(): number {
    return pileSizeFor(this.cardCount);
  }

  /** Stage placement of the top discard card. */
  protected get placement() {
    return pilePlacement(this.ownedByPlayer, 'discardPile');
  }

  /** Stage position of the discard pile size indicator. */
  protected get indicatorPosition() {
    return pileIndicatorPosition(this.ownedByPlayer, 'discardPile');
  }

  /**
   * Stage position of the discard pile card, computed from live DOM bounds so
   * flight animation deltas follow the actual layout.
   */
  stagePosition(): { x: number; y: number } {
    const element = this.card?.getCardElement();
    if (!element) return { ...PILE_POSITIONS[this.ownedByPlayer ? 'player' : 'opponent'].discardPile };
    const board = element.closest('app-board');
    const stageRect = board?.getBoundingClientRect() ?? new DOMRect(0, 0, 1, 1);
    return rectCenterToStagePercent(element.getBoundingClientRect(), stageRect);
  }
}
