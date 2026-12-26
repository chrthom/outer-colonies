import {
  AfterViewInit,
  Component,
  EventEmitter,
  Input,
  OnChanges,
  OnDestroy,
  Output,
  QueryList,
  SimpleChanges,
  ViewChildren,
  inject
} from '@angular/core';
import { ClientCard, ClientCardStack, ClientCardStackAttribute } from '@shared/interfaces/client_state';
import { animationConfig } from '../config/animation';
import { AssetPreloaderService } from '../services/asset_preloader_service';
import { GameInteractionService } from '../services/game_interaction_service';
import { SchedulerService } from '../services/scheduler_service';
import {
  CARD_DEPTH,
  CARD_DISTANCE,
  CARD_EASING,
  CARD_TILT,
  cardPlacement,
  CardPlacement,
  RETRACT_BUTTON_OFFSET,
  SUMMARY_BOX_LAYOUT,
  stackCardAngle,
  stackCardExpandedPosition,
  stackCardPosition,
  stackDepth,
  stackMaxIndex,
  StagePoint
} from './board_layout';
import { BoardCardComponent, BoardCardHighlight } from './board_card.component';
import { RetractCardButtonComponent } from './retract_card_button.component';

/** Flight target for a card leaving the board towards a deck or discard pile. */
export interface CardFlightTarget {
  placement: CardPlacement;
}

/**
 * Resolves stack-external card placements: the origin a newly attached card
 * flies in from (hand card or deck position), and the flight target of a card
 * leaving the stack (deck or discard pile placement).
 */
export interface StackCardResolver {
  origin?(card: ClientCard): CardPlacement | undefined;
  flightTarget(card: ClientCard): CardFlightTarget | undefined;
}

/** Internal per-card view state of a stack. */
interface StackCardEntry {
  data: ClientCard;
  highlight: BoardCardHighlight;
  initialPlacement: CardPlacement;
  /** Set while the card animates towards its deck/discard flight target. */
  departing?: boolean;
}

/** Position and content of one attribute summary box. */
interface SummaryBox {
  attribute: ClientCardStackAttribute;
  position: StagePoint;
}

/**
 * A card stack on the board: renders its member cards (cropped board cards
 * with retract buttons and an attribute summary), reconciles them with server
 * data in place, expands on hover for inspection, and flies removed cards to
 * their deck or discard pile.
 */
@Component({
  selector: 'app-card-stack',
  imports: [BoardCardComponent, RetractCardButtonComponent],
  template: `
    <div class="card-stack" [class.hovered]="hovered" [class.departing]="departing">
      @for (entry of entries; track entry.data.uuid) {
        <app-board-card
          [cardId]="entry.data.id"
          [cropped]="true"
          [ownedByPlayer]="stack.ownedByPlayer"
          [highlight]="entry.highlight"
          [initialPlacement]="entry.initialPlacement"
          [enableZoom]="true"
          (cardClick)="onCardClick(entry.data)"
          (cardPointerEnter)="onCardPointerEnter()"
          (cardPointerLeave)="onCardPointerLeave()"
        />
        @if (entry.data.retractable && !entry.departing) {
          <app-retract-card-button
            [stackUUID]="stack.uuid"
            [cardUUID]="entry.data.uuid"
            [position]="retractButtonPosition(entry)"
            [shown]="retractButtonShown(entry)"
            [critical]="entry.data.insufficientEnergy"
            (pointerEnter)="onCardPointerEnter()"
            (pointerLeave)="onCardPointerLeave()"
          />
        }
      }
      @for (box of summaryBoxes; track $index) {
        <span
          class="summary-box"
          [style.transform]="'translate3d(' + box.position.x + 'cqw, ' + box.position.y + 'cqh, 0)'"
        >
          <img
            class="summary-box-image"
            [src]="boxImageUrl(box.attribute.warning)"
            alt=""
            crossorigin="anonymous"
          />
          <img class="summary-icon" [src]="iconUrl(box.attribute.icon)" alt="" crossorigin="anonymous" />
          <span class="summary-value">{{ box.attribute.value }}</span>
        </span>
      }
    </div>
  `,
  styles: `
    :host {
      display: block;
      pointer-events: none;
    }
    .card-stack {
      position: relative;
      width: 100%;
      height: 100%;
    }
    .summary-box {
      position: absolute;
      left: 0;
      top: 0;
      width: var(--oc-summary-box-w);
      height: var(--oc-summary-box-h);
      z-index: 30;
      opacity: var(--oc-alpha-faded);
      transition: opacity 550ms ease;
      animation: summary-fade-in 550ms ease;
    }
    .card-stack.hovered .summary-box {
      opacity: 1;
    }
    .card-stack.departing .summary-box {
      opacity: 0;
    }
    .summary-box-image {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
    }
    .summary-icon {
      position: absolute;
      width: var(--oc-summary-icon-w);
      height: var(--oc-summary-icon-h);
      top: calc(50% - var(--oc-summary-icon-offset-y));
      left: calc(50% - var(--oc-summary-icon-offset-x));
      transform: translate(-50%, -50%);
    }
    .summary-value {
      position: absolute;
      top: calc(50% + var(--oc-summary-icon-offset-y));
      left: calc(50% + var(--oc-summary-icon-offset-x));
      transform: translate(-50%, -50%);
      color: var(--oc-color-neutral);
      font-family: var(--oc-font-caption);
      font-size: var(--oc-font-size-small);
    }
    @keyframes summary-fade-in {
      from {
        opacity: 0;
      }
      to {
        opacity: var(--oc-alpha-faded);
      }
    }
  `
})
export class CardStackComponent implements OnChanges, AfterViewInit, OnDestroy {
  @Input() stack!: ClientCardStack;
  /**
   * Creation placement of the first card, e.g. the hand card position or
   * maximized tactic preview position the stack was played from.
   */
  @Input() origin?: CardPlacement;
  /** Resolves origins and flight targets through the board's card state. */
  @Input() cardResolver?: StackCardResolver;
  /** Whole-stack departure flag: all cards fly to their flight targets. */
  @Input() departing = false;
  @Input() stackHighlight: BoardCardHighlight = 'none';
  @Input() cardHighlights = new Map<string, BoardCardHighlight>();

  /** Emits once after the last departing card finished its flight. */
  @Output() readonly departed = new EventEmitter<void>();

  @ViewChildren(BoardCardComponent) private cardComponents?: QueryList<BoardCardComponent>;

  protected entries: StackCardEntry[] = [];
  protected summaryBoxes: SummaryBox[] = [];
  protected hovered = false;

  private readonly interaction = inject(GameInteractionService);
  private readonly assetPreloader = inject(AssetPreloaderService);
  private readonly scheduler = inject(SchedulerService);

  private started = false;
  private pendingTargets = new Map<string, CardPlacement>();
  private pendingFlights = new Set<string>();
  private cardMap = new Map<string, BoardCardComponent>();
  private readonly pendingTimers = new Set<() => void>();

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['departing']) {
      if (this.departing) {
        this.startDeparture();
        return;
      }
      // The stack re-appeared in the state while its departure flights were
      // still running; re-adopt the rendered cards instead of flying them away.
      this.cancelDeparture();
    }
    if (changes['stack']) {
      this.reconcile();
    }
    this.applyHighlights();
  }

  ngOnDestroy(): void {
    this.pendingTimers.forEach(cancel => cancel());
    this.pendingTimers.clear();
  }

  ngAfterViewInit(): void {
    this.cardComponents?.changes.subscribe(() => this.onCardsChanged());
    this.onCardsChanged();
  }

  /**
   * Returns the current (mid-flight aware) placement of a member card, used
   * for attack flashes and damage indicators.
   */
  getCardPlacement(cardUUID: string): CardPlacement | undefined {
    return this.cardMap.get(cardUUID)?.getPlacement();
  }

  /**
   * Flashes the given member card as an attacking weapon: selected highlight
   * for the attack animation window, then back to the derived state.
   */
  animateAttackCard(cardUUID: string): void {
    const entry = this.entries.find(e => e.data.uuid == cardUUID);
    if (!entry) return;
    entry.highlight = 'selected';
    this.scheduleTracked(animationConfig.duration.attack, () => this.applyHighlights());
  }

  // Timers are tracked so ngOnDestroy can cancel them instead of letting them
  // fire against the destroyed component.
  private scheduleTracked(delayMs: number, callback: () => void): void {
    const cancel = this.scheduler.schedule(delayMs, () => {
      this.pendingTimers.delete(cancel);
      callback();
    });
    this.pendingTimers.add(cancel);
  }

  /** Reports the member card click as a card stack interaction. */
  protected onCardClick(card: ClientCard): void {
    this.interaction.clickCardStack(this.stack.uuid, card.uuid);
  }

  /** Marks the stack hovered and expands it if hover expansion is enabled. */
  protected onCardPointerEnter(): void {
    if (this.departing) return;
    this.hovered = true;
    if (this.expandableOnHover()) {
      this.tweenEntries(this.activeEntryCount() > 1);
    }
  }

  /** Collapses the stack back to its rest slots. */
  protected onCardPointerLeave(): void {
    if (this.departing) return;
    this.hovered = false;
    this.tweenEntries(false);
  }

  /**
   * Stage position of a card's retract button: while the stack is expanded the
   * button follows the expanded slot; a critical button on a collapsed stack
   * stays glued to its card.
   */
  protected retractButtonPosition(entry: StackCardEntry): StagePoint {
    const expand = this.hovered && this.expandableOnHover();
    const position = expand
      ? stackCardExpandedPosition(this.stack, entry.data.index)
      : stackCardPosition(this.stack, entry.data.index);
    return {
      x: position.x + RETRACT_BUTTON_OFFSET.x,
      y: position.y + RETRACT_BUTTON_OFFSET.y
    };
  }

  /** Whether the retract button is visible: hovered and expandable, or critical. */
  protected retractButtonShown(entry: StackCardEntry): boolean {
    return entry.data.insufficientEnergy || (this.hovered && this.expandableOnHover());
  }

  /** Asset URL of the summary box background (red for warnings, blue otherwise). */
  protected boxImageUrl(warning?: boolean): string {
    return this.assetPreloader.getCardUtilUrl(`stack_info_box_${warning ? 'red' : 'blue'}`);
  }

  /** Asset URL of an attribute icon. */
  protected iconUrl(icon: string): string {
    return this.assetPreloader.getAttributeUrl(icon);
  }

  private expandableOnHover(): boolean {
    return this.interaction.isStackExpandableOnHover();
  }

  private activeEntryCount(): number {
    return this.entries.filter(e => !e.departing).length;
  }

  /** Called after the card view changed so pending animations can address fresh components. */
  private onCardsChanged(): void {
    this.rebuildCardMap();
    if (!this.started) {
      this.started = true;
      // A freshly created stack animates its cards from their creation
      // placements into the collapsed stack layout.
      this.tweenEntries(false);
    }
    this.applyPendingTargets();
  }

  /**
   * Reconciles member cards with the latest stack data, ported from the
   * former `CardStack.update`: removed cards fly away, kept cards update in
   * place, and new cards fly in from their resolved origins.
   */
  private reconcile(): void {
    const departing = this.entries.filter(e => e.departing);
    const active = this.entries.filter(e => !e.departing);
    const newUuids = new Set(this.stack.cards.map(c => c.uuid));

    active.forEach(entry => {
      if (!newUuids.has(entry.data.uuid)) {
        this.flyAway(entry);
        departing.push(entry);
      }
    });

    const kept = new Map(active.filter(e => newUuids.has(e.data.uuid)).map(e => [e.data.uuid, e] as const));
    const nextActive = this.stack.cards.map(card => {
      const existing = kept.get(card.uuid);
      if (existing) {
        existing.data = card;
        return existing;
      }
      return this.createEntry(card);
    });
    this.entries = nextActive.concat(departing);

    this.updateSummaryBoxes();
    this.tweenEntries(false);
    if (this.hovered && this.expandableOnHover()) {
      this.tweenEntries(this.activeEntryCount() > 1);
    }
  }

  private createEntry(card: ClientCard): StackCardEntry {
    const target = this.targetPlacement(card.index, false);
    if (!this.started) {
      // Stack creation: only the first card flies in from an origin placement.
      return {
        data: card,
        highlight: 'none',
        initialPlacement: card.index == 0 ? (this.origin ?? target) : target
      };
    }
    // Cards attached later fly in from a hand card or deck position.
    return { data: card, highlight: 'none', initialPlacement: this.cardResolver?.origin?.(card) ?? target };
  }

  private targetPlacement(index: number, expand: boolean): CardPlacement {
    const position = expand
      ? stackCardExpandedPosition(this.stack, index)
      : stackCardPosition(this.stack, index);
    return cardPlacement(
      position,
      expand ? CARD_DISTANCE.expanded : CARD_DISTANCE.board,
      expand ? CARD_TILT.neutral : CARD_TILT.board,
      stackCardAngle(this.stack, index, position, expand),
      expand ? CARD_DEPTH.cardStackExpanded : stackDepth(this.stack)
    );
  }

  /** Animates all non-departing cards to their collapsed or expanded slots. */
  private tweenEntries(expand: boolean): void {
    this.entries
      .filter(entry => !entry.departing)
      .forEach(entry =>
        this.pendingTargets.set(entry.data.uuid, this.targetPlacement(entry.data.index, expand))
      );
    this.applyPendingTargets();
  }

  /**
   * Collapses the stack when an attack animation starts, so no card stays
   * expanded while damage is applied. Mirrors the former renderer: only
   * multi-card stacks collapse, and a hovered stack keeps its summary boxes
   * visible during the attack.
   */
  collapseForAttack(): void {
    if (this.activeEntryCount() > 1) {
      this.tweenEntries(false);
    }
  }

  /** Starts the discard/retract flight of a card leaving the stack. */
  private flyAway(entry: StackCardEntry): void {
    const target = this.cardResolver?.flightTarget(entry.data);
    if (!target) {
      // Without a resolvable target the card simply vanishes with the stack.
      this.entries = this.entries.filter(e => e != entry);
      return;
    }
    entry.departing = true;
    entry.highlight = 'none';
    this.pendingFlights.add(entry.data.uuid);
    this.pendingTargets.set(entry.data.uuid, { ...target.placement, depth: CARD_DEPTH.discardCard });
  }

  /** Marks the whole stack as departing and flies every card away. */
  private startDeparture(): void {
    if (!this.started) {
      // The stack never rendered; nothing to animate.
      this.departed.emit();
      return;
    }
    this.hovered = false;
    this.entries.forEach(entry => {
      if (!entry.departing) this.flyAway(entry);
    });
    this.applyPendingTargets();
    if (this.entries.filter(e => e.departing).length == 0) {
      this.entries = [];
      this.departed.emit();
    }
  }

  // Re-adopts mid-departure cards after the stack re-appeared in the state:
  // the running flights are redirected back to the collapsed stack slots (a
  // superseded animateTo never fires the cancelled flight's onComplete).
  private cancelDeparture(): void {
    this.pendingFlights.clear();
    this.entries.forEach(entry => (entry.departing = false));
    this.tweenEntries(false);
  }

  private applyPendingTargets(): void {
    for (const [uuid, placement] of this.pendingTargets) {
      const component = this.cardMap.get(uuid);
      if (!component) continue; // not rendered yet; applied after the view change
      this.pendingTargets.delete(uuid);
      const flight = this.pendingFlights.has(uuid);
      component.animateTo(placement, {
        duration: animationConfig.duration.move,
        easing: CARD_EASING.position,
        onComplete: () => {
          if (flight) this.finishFlight(uuid);
        }
      });
    }
  }

  private finishFlight(uuid: string): void {
    this.pendingFlights.delete(uuid);
    this.entries = this.entries.filter(e => e.data.uuid != uuid);
    if (this.departing && this.pendingFlights.size == 0) {
      this.departed.emit();
    }
  }

  private rebuildCardMap(): void {
    this.cardMap.clear();
    this.cardComponents?.forEach((component, index) => {
      const entry = this.entries[index];
      if (entry) this.cardMap.set(entry.data.uuid, component);
    });
  }

  private updateSummaryBoxes(): void {
    const baseX = stackCardPosition(this.stack, 0).x;
    const baseY = stackCardPosition(this.stack, stackMaxIndex(this.stack)).y;
    this.summaryBoxes = this.stack.attributes.map((attribute, index) => ({
      attribute,
      position: {
        x:
          baseX +
          ((index % SUMMARY_BOX_LAYOUT.boxesPerRow) - (SUMMARY_BOX_LAYOUT.boxesPerRow - 1) / 2) *
            SUMMARY_BOX_LAYOUT.xStep,
        y: baseY - Math.floor(index / SUMMARY_BOX_LAYOUT.boxesPerRow) * SUMMARY_BOX_LAYOUT.yStep
      }
    }));
  }

  /** Applies derived highlight states to all member cards, mirroring the former update order. */
  private applyHighlights(): void {
    this.entries
      .filter(entry => !entry.departing)
      .forEach(entry => {
        let highlight: BoardCardHighlight = 'none';
        if (this.stackHighlight == 'disabled') highlight = 'disabled';
        const cardHighlight = this.cardHighlights.get(entry.data.uuid);
        if (cardHighlight == 'selected') highlight = 'selected';
        else if (cardHighlight == 'selectable') highlight = 'selectable';
        if (this.stackHighlight == 'selectable') highlight = 'selectable';
        else if (this.stackHighlight == 'selected') highlight = 'selected';
        entry.highlight = highlight;
      });
  }
}
