import { Component, Input, ViewChild, inject } from '@angular/core';
import { constants } from '@shared/config/constants';
import { AssetPreloaderService } from '../services/asset_preloader_service';
import {
  CARD_DEPTH,
  CARD_SCALE,
  CARD_TILT,
  CardPlacement,
  PILE_POSITIONS,
  VALUE_INDICATOR_OFFSETS
} from './board_layout';
import { BoardCardComponent } from './board_card.component';
import { ValueIndicatorComponent } from './value_indicator.component';
import { rectCenterToStagePercent } from './transform_math';

/** Maps a pile count to the pile depth visual (1-4), kept from the former `setPileSize`. */
export function pileSizeFor(count: number): number {
  if (count > 55) return 4;
  if (count > 30) return 3;
  if (count > 15) return 2;
  if (count > 5) return 1;
  return 0;
}

/** Stage placement of a pile card for the given owner. */
export function pilePlacement(ownedByPlayer: boolean, kind: 'deck' | 'discardPile'): CardPlacement {
  const piles = ownedByPlayer ? PILE_POSITIONS.player : PILE_POSITIONS.opponent;
  return {
    position: { ...piles[kind] },
    scale: CARD_SCALE.board,
    tilt: CARD_TILT.board,
    angle: ownedByPlayer ? 0 : 180,
    depth: CARD_DEPTH.cardStack
  };
}

/** Stage position of the value indicator next to a pile. */
export function pileIndicatorPosition(ownedByPlayer: boolean, kind: 'deck' | 'discardPile') {
  const offsets = ownedByPlayer ? VALUE_INDICATOR_OFFSETS.player : VALUE_INDICATOR_OFFSETS.opponent;
  const piles = ownedByPlayer ? PILE_POSITIONS.player : PILE_POSITIONS.opponent;
  return { x: piles[kind].x + offsets.x, y: piles[kind].y + offsets.y };
}

/**
 * The deck pile of one player: a stack of face-down cards whose depth visual
 * and counter follow the remaining deck size.
 */
@Component({
  selector: 'app-deck-pile',
  imports: [BoardCardComponent, ValueIndicatorComponent],
  template: `
    <app-board-card
      #card
      [cardId]="cardBackId"
      [ownedByPlayer]="ownedByPlayer"
      [pileSize]="pileSize"
      [initialPlacement]="placement"
      [interactive]="false"
    />
    <app-value-indicator [value]="deckSize" [critical]="deckSize < 10" [position]="indicatorPosition" />
  `,
  styles: `
    :host {
      display: block;
      pointer-events: none;
    }
  `
})
export class DeckPileComponent {
  @Input() ownedByPlayer!: boolean;
  /** Remaining deck size as reported by the session state. */
  @Input() deckSize!: number;

  @ViewChild('card') private card?: BoardCardComponent;

  protected readonly assetPreloader = inject(AssetPreloaderService);

  protected readonly cardBackId = constants.cardBackSideID;

  /** Pile depth visual (1-4) for the remaining deck size. */
  protected get pileSize(): number {
    return pileSizeFor(this.deckSize);
  }

  /** Stage placement of the deck card. */
  protected get placement(): CardPlacement {
    return pilePlacement(this.ownedByPlayer, 'deck');
  }

  /** Stage position of the deck size indicator. */
  protected get indicatorPosition() {
    return pileIndicatorPosition(this.ownedByPlayer, 'deck');
  }

  /**
   * Stage position of the deck card, computed from live DOM bounds so flight
   * animation deltas follow the actual layout.
   */
  stagePosition(): { x: number; y: number } {
    const element = this.card?.getCardElement();
    if (!element) return { ...PILE_POSITIONS[this.ownedByPlayer ? 'player' : 'opponent'].deck };
    const board = element.closest('app-board');
    const stageRect = board?.getBoundingClientRect() ?? new DOMRect(0, 0, 1, 1);
    return rectCenterToStagePercent(element.getBoundingClientRect(), stageRect);
  }
}
