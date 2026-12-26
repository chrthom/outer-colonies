import {
  AfterViewInit,
  Component,
  EventEmitter,
  Input,
  OnChanges,
  Output,
  QueryList,
  ViewChildren,
  inject
} from '@angular/core';
import { constants } from '@shared/config/constants';
import { ClientHandCard } from '@shared/interfaces/client_state';
import { animationConfig } from '../config/animation';
import { GameInteractionService } from '../services/game_interaction_service';
import {
  CARD_DEPTH,
  CARD_DISTANCE,
  CARD_EASING,
  CARD_TILT,
  CardPlacement,
  cardPlacement,
  handCardAngle,
  handCardExpandPosition,
  handCardPosition,
  MAXIMIZED_TACTIC_CARD_TARGET,
  projectStagePoint,
  projectedScale
} from './board_layout';
import { BoardCardComponent, BoardCardHighlight } from './board_card.component';

/**
 * A card in the player's or opponent's hand: fanned out at the right stage
 * edge, lifted and spread on hover (own cards only), and animated from the
 * deck on draw. A highlighted tactic card becomes the maximized preview at
 * the stage center while its intervention window is open.
 */
@Component({
  selector: 'app-hand-card',
  imports: [BoardCardComponent],
  template: `
    <app-board-card
      [cardId]="displayCardId"
      [ownedByPlayer]="data.ownedByPlayer"
      [highlight]="highlight"
      [initialPlacement]="originPlacement"
      [enableZoom]="data.ownedByPlayer"
      (cardClick)="onCardClick()"
      (cardPointerEnter)="cardPointerEnter.emit()"
      (cardPointerLeave)="cardPointerLeave.emit()"
    />
  `,
  styles: `
    :host {
      display: block;
      pointer-events: none;
    }
  `
})
export class HandCardComponent implements OnChanges, AfterViewInit {
  @Input() data!: ClientHandCard;
  /** Current number of cards in the owning player's hand. */
  @Input() handSize!: number;
  @Input() highlight: BoardCardHighlight = 'none';
  /** Deck placement the card is drawn from on creation. */
  @Input() originPlacement!: CardPlacement;
  /**
   * Card id to display while this card is the maximized tactic card preview,
   * or `undefined` while it is a regular hand card. A defined value switches
   * the card to the centered preview placement.
   */
  @Input() maximizedCardId?: number;
  /** Discard/retract flight target; the card departs on the next change. */
  @Input() flightTarget?: CardPlacement;

  @Output() readonly cardPointerEnter = new EventEmitter<void>();
  @Output() readonly cardPointerLeave = new EventEmitter<void>();
  /** Emits the hand card click for maximized-preview dismissal by the board. */
  @Output() readonly cardClick = new EventEmitter<void>();
  /** Emits once after the departure flight finished. */
  @Output() readonly departed = new EventEmitter<void>();

  @ViewChildren(BoardCardComponent) private cardComponents?: QueryList<BoardCardComponent>;

  private readonly interaction = inject(GameInteractionService);

  private started = false;
  private pendingTarget?: { placement: CardPlacement; duration: number; isFlight?: boolean };
  private card?: BoardCardComponent;

  /** Card back side for opponent hand cards; own cards show their face. */
  protected get displayCardId(): number {
    if (this.maximizedCardId != undefined) return this.maximizedCardId;
    return this.data.ownedByPlayer ? this.data.cardId : constants.cardBackSideID;
  }

  ngOnChanges(): void {
    if (this.flightTarget) {
      this.pendingTarget = {
        placement: { ...this.flightTarget, depth: CARD_DEPTH.discardCard },
        duration: animationConfig.duration.move,
        isFlight: true
      };
    } else if (this.maximizedCardId != undefined) {
      // A highlighted tactic card stays re-asserted as the centered preview
      // on every hand update while its intervention window is open. Its
      // target already matches the former camera projection (the former
      // renderer used the max card position factors calibrated to project
      // near-identically to the layout coordinate), so only its scale is
      // derived from the near distance.
      this.pendingTarget = {
        placement: {
          position: { ...MAXIMIZED_TACTIC_CARD_TARGET },
          scale: projectedScale(CARD_DISTANCE.near),
          tilt: CARD_TILT.neutral,
          angle: 0,
          depth: CARD_DEPTH.maxedTacticCard
        },
        duration: animationConfig.duration.showTacticCard
      };
    } else {
      // Draw flight on creation and slot updates when the fan is reshuffled.
      this.pendingTarget = {
        placement: this.handPlacement(),
        duration: animationConfig.duration.draw
      };
    }
    // Applies immediately once the card component exists; otherwise the
    // target stays queued for the first view init.
    this.applyPendingTarget();
  }

  ngAfterViewInit(): void {
    this.cardComponents?.changes.subscribe(() => this.syncCard());
    this.syncCard();
  }

  /** Applies a fan spread while a sibling card is hovered. */
  expandFromHover(hoveredIndex: number): void {
    if (this.maximizedCardId != undefined || this.flightTarget) return;
    const placement = this.handPlacement();
    this.animateTo(
      {
        ...placement,
        position: projectStagePoint(
          handCardExpandPosition(this.data, this.handSize, hoveredIndex),
          CARD_DISTANCE.board
        )
      },
      animationConfig.duration.handExpand
    );
  }

  /** Collapses the fan back to the regular hand slots. */
  collapseFromHover(): void {
    if (this.maximizedCardId != undefined || this.flightTarget) return;
    this.animateTo(this.handPlacement(), animationConfig.duration.handExpand);
  }

  /** Returns the card's current (mid-flight aware) placement. */
  getPlacement(): CardPlacement | undefined {
    return this.card?.getPlacement();
  }

  /**
   * Clicks the hand card: dismisses the maximized tactic preview, or reports
   * the regular hand card click intent.
   */
  protected onCardClick(): void {
    if (this.maximizedCardId != undefined) {
      this.cardClick.emit();
      return;
    }
    this.interaction.clickHandCard(this.data.uuid);
  }

  private syncCard(): void {
    this.card = this.cardComponents?.first;
    if (!this.card) return;
    if (!this.started) {
      this.started = true;
      this.card.applyPlacement(this.originPlacement);
    }
    this.applyPendingTarget();
  }

  /**
   * Starts the queued placement animation once the card component exists;
   * before that the target stays queued for the first view init.
   */
  private applyPendingTarget(): void {
    if (!this.pendingTarget || !this.card) return;
    const target = this.pendingTarget;
    this.pendingTarget = undefined;
    this.card.animateTo(target.placement, {
      duration: target.duration,
      easing: CARD_EASING.position,
      onComplete: () => {
        if (target.isFlight) this.departed.emit();
      }
    });
  }

  private handPlacement(): CardPlacement {
    return cardPlacement(
      handCardPosition(this.data, this.handSize),
      CARD_DISTANCE.board,
      CARD_TILT.neutral,
      handCardAngle(this.data, this.handSize),
      CARD_DEPTH.handCard
    );
  }

  private animateTo(placement: CardPlacement, duration: number): void {
    this.pendingTarget = { placement, duration };
    this.syncCard();
  }
}
