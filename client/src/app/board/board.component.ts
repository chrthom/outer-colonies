import {
  AfterViewInit,
  Component,
  ElementRef,
  NgZone,
  OnDestroy,
  OnInit,
  QueryList,
  ViewChild,
  ViewChildren,
  inject
} from '@angular/core';
import { EventType } from '@shared/config/enums';
import {
  ClientAttack,
  ClientCard,
  ClientCardStack,
  ClientEvent,
  ClientHandCard
} from '@shared/interfaces/client_state';
import { Subscription } from 'rxjs';
import { animationConfig } from '../config/animation';
import { AssetPreloaderService } from '../services/asset_preloader_service';
import { GameInteractionService } from '../services/game_interaction_service';
import { GameSessionService } from '../services/game_session_service';
import { SchedulerService } from '../services/scheduler_service';
import { FxService } from '../fx/fx_service';
import {
  CARD_DEPTH,
  CARD_DISTANCE,
  CARD_TILT,
  CardPlacement,
  PILE_POSITIONS,
  projectStagePoint,
  projectedScale,
  StagePoint
} from './board_layout';
import { BoardCardHighlight } from './board_card.component';
import { CardStackComponent, StackCardResolver } from './card_stack.component';
import { HandCardComponent } from './hand_card.component';
import { DeckPileComponent } from './deck_pile.component';
import { DiscardPileComponent } from './discard_pile.component';
import { ZoneMarkersComponent } from './zone_markers.component';

/** Rendered card stack with its derived highlight state. */
interface StackVM {
  data: ClientCardStack;
  origin?: CardPlacement;
  departing: boolean;
  stackHighlight: BoardCardHighlight;
  cardHighlights: Map<string, BoardCardHighlight>;
  resolver: StackCardResolver;
}

/** Rendered hand card with derived and departing state. */
interface HandCardVM {
  data: ClientHandCard;
  highlight: BoardCardHighlight;
  originPlacement: CardPlacement;
  maximizedCardId?: number;
  flightTarget?: CardPlacement;
}

/** Transient floating attack/defense damage number. */
interface DamageNumberVM {
  id: number;
  value: number;
  color: string;
  position: StagePoint;
}

/** Attack indicator values in display order with their color tokens. */
const DAMAGE_KEYS: Array<{ key: 'pointDefense' | 'shield' | 'armour' | 'damage'; color: string }> = [
  { key: 'pointDefense', color: 'var(--oc-color-point-defense)' },
  { key: 'shield', color: 'var(--oc-color-shield)' },
  { key: 'armour', color: 'var(--oc-color-armour)' },
  { key: 'damage', color: 'var(--oc-color-damage)' }
];

/**
 * The interactive game board: zone markers, deck and discard piles, card
 * stacks, hand cards, the maximized tactic card preview, and attack damage
 * indicators, all as Angular HTML/CSS 3D components laid out in
 * stage-relative percent coordinates. It reconciles the rendered cards with
 * the sequenced state update steps of the `GameSessionService`, mirroring the
 * former board renderer's game scene.
 */
@Component({
  selector: 'app-board',
  imports: [
    ZoneMarkersComponent,
    DeckPileComponent,
    DiscardPileComponent,
    CardStackComponent,
    HandCardComponent
  ],
  template: `
    <div class="board-root" [style.--oc-zone-corner-icon]="'url(' + zoneCornerUrl + ')'">
      <app-zone-markers />
      <app-deck-pile #opponentDeck [ownedByPlayer]="false" [deckSize]="opponentDeckSize" />
      <app-discard-pile
        #opponentDiscard
        [ownedByPlayer]="false"
        [topCardId]="opponentDiscardTop"
        [cardCount]="opponentDiscardCount"
      />
      <app-deck-pile #playerDeck [ownedByPlayer]="true" [deckSize]="playerDeckSize" />
      <app-discard-pile
        #playerDiscard
        [ownedByPlayer]="true"
        [topCardId]="playerDiscardTop"
        [cardCount]="playerDiscardCount"
      />
      @for (vm of stacks; track vm.data.uuid) {
        <app-card-stack
          [stack]="vm.data"
          [origin]="vm.origin"
          [departing]="vm.departing"
          [cardResolver]="vm.resolver"
          [stackHighlight]="vm.stackHighlight"
          [cardHighlights]="vm.cardHighlights"
          (departed)="onStackDeparted(vm)"
        />
      }
      @for (vm of handCards; track vm.data.uuid) {
        <app-hand-card
          [data]="vm.data"
          [handSize]="handSize(vm.data.ownedByPlayer)"
          [highlight]="vm.highlight"
          [originPlacement]="vm.originPlacement"
          [maximizedCardId]="vm.maximizedCardId"
          [flightTarget]="vm.flightTarget"
          (cardPointerEnter)="onHandCardHover(vm.data.ownedByPlayer, vm.data.index)"
          (cardPointerLeave)="onHandCardLeave()"
          (cardClick)="discardMaximizedTacticCard()"
          (departed)="onHandCardDeparted(vm)"
        />
      }
      @for (n of damageNumbers; track n.id) {
        <span
          class="damage-number"
          [style.color]="n.color"
          [style.transform]="
            'translate3d(' + n.position.x + 'cqw, ' + n.position.y + 'cqh, 0) translate(-50%, -100%)'
          "
          >{{ n.value }}</span
        >
      }
    </div>
  `,
  styles: `
    :host {
      position: absolute;
      inset: 0;
      z-index: 1;
      pointer-events: none;
      display: block;
    }
    .board-root {
      position: relative;
      width: 100%;
      height: 100%;
      container-type: size;
      pointer-events: none;
      // Board geometry custom properties, sized against the 2400×1350
      // reference stage the card textures were designed for.
      --oc-card-width: 17.125cqw;
      --oc-card-height: 41.556cqh;
      --oc-corner-size: 2.5cqw;
      // Perspective divide anchor of the zone corner markers: the former
      // camera axis (885, 675) shifted by the corner element's half size
      // (30px on the reference stage), as in the board card transforms.
      --oc-corner-anchor-x: 35.625cqw;
      --oc-corner-anchor-y: 47.778cqh;
      --oc-zone-tilt: 30deg;
      --oc-retract-size-w: 1.792cqw;
      --oc-retract-size-h: 3.185cqh;
      --oc-summary-box-w: 2.917cqw;
      --oc-summary-box-h: 4.667cqh;
      --oc-summary-icon-w: 1.042cqw;
      --oc-summary-icon-h: 1.852cqh;
      --oc-summary-icon-offset-x: 0.125cqw;
      --oc-summary-icon-offset-y: 0.741cqh;
      --oc-value-indicator-w: 2.667cqw;
      --oc-value-indicator-h: 2.37cqh;
    }
    .damage-number {
      position: absolute;
      left: 0;
      top: 0;
      z-index: 70;
      font-family: var(--oc-font-caption);
      font-size: var(--oc-font-size-large);
      animation: damage-float 2300ms linear forwards;
    }
    @keyframes damage-float {
      from {
        opacity: 1;
      }
      to {
        opacity: 0;
        translate: 0 -11.111cqh;
      }
    }
  `
})
export class BoardComponent implements AfterViewInit, OnDestroy, OnInit {
  @ViewChild('playerDeck') private playerDeck?: DeckPileComponent;
  @ViewChild('opponentDeck') private opponentDeck?: DeckPileComponent;
  @ViewChild('playerDiscard') private playerDiscard?: DiscardPileComponent;
  @ViewChild('opponentDiscard') private opponentDiscard?: DiscardPileComponent;
  @ViewChildren(CardStackComponent) private stackComponents?: QueryList<CardStackComponent>;
  @ViewChildren(HandCardComponent) private handComponents?: QueryList<HandCardComponent>;

  protected stacks: StackVM[] = [];
  protected handCards: HandCardVM[] = [];
  protected damageNumbers: DamageNumberVM[] = [];
  protected playerDeckSize = 0;
  protected opponentDeckSize = 0;
  protected playerDiscardTop = 0;
  protected playerDiscardCount = 0;
  protected opponentDiscardTop = 0;
  protected opponentDiscardCount = 0;

  private readonly session = inject(GameSessionService);
  private readonly interaction = inject(GameInteractionService);
  private readonly assetPreloader = inject(AssetPreloaderService);
  private readonly scheduler = inject(SchedulerService);
  private readonly fx = inject(FxService);
  private readonly zone = inject(NgZone);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  private readonly subscriptions = new Subscription();
  private readonly resolverCache = new Map<string, StackCardResolver>();
  private readonly handComponentMap = new Map<string, HandCardComponent>();
  private readonly stackComponentMap = new Map<string, CardStackComponent>();
  private damageNumberId = 0;
  private discardPileIds = { player: [] as number[], opponent: [] as number[] };
  private readonly pendingTimers = new Set<() => void>();
  private destroyed = false;

  /** Asset URL of the zone corner marker icon. */
  protected get zoneCornerUrl(): string {
    return this.assetPreloader.getZoneCornerUrl();
  }

  ngOnInit(): void {
    void this.setup();
  }

  ngAfterViewInit(): void {
    this.stackComponents?.changes.subscribe(() => this.rebuildStackComponentMap());
    this.handComponents?.changes.subscribe(() => this.rebuildHandComponentMap());
    this.rebuildStackComponentMap();
    this.rebuildHandComponentMap();
  }

  ngOnDestroy(): void {
    this.subscriptions.unsubscribe();
    this.destroyed = true;
    this.pendingTimers.forEach(cancel => cancel());
    this.pendingTimers.clear();
    this.interaction.registerDiscardMaximizedTacticCardHandler(undefined);
  }

  /** Number of cards in the given player's hand. */
  protected handSize(ownedByPlayer: boolean): number {
    return this.session.getPlayerState(ownedByPlayer).hand.length;
  }

  private async setup(): Promise<void> {
    try {
      const preloadCardIds = this.session.gameParams?.preloadCardIds ?? [];
      await this.assetPreloader.preloadMatch(preloadCardIds);
      // The board can be destroyed while card images load (player leaves the
      // match during preload); a late continuation must not bind zombie
      // subscriptions or restart the session the player just left.
      if (this.destroyed) return;
      this.bindServices();
      this.session.startSession();
    } catch (err) {
      // A failed board setup leaves no in-game fallback, so this is a fatal
      // boot error that may use console.error even in production.
      console.error(`Failed to initialize game board: ${err}`);
    }
  }

  private bindServices(): void {
    this.interaction.registerDiscardMaximizedTacticCardHandler(() => this.discardMaximizedTacticCard());

    this.subscriptions.add(
      this.session.attackAnimation$.subscribe(attack => this.zone.run(() => this.animateAttack(attack)))
    );
    this.subscriptions.add(
      this.session.syncBoardStep$.subscribe(() => this.zone.run(() => this.updateCardStacks()))
    );
    this.subscriptions.add(
      this.session.syncHandStep$.subscribe(() => this.zone.run(() => this.updateHandCards()))
    );
    this.subscriptions.add(
      this.session.syncViewStep$.subscribe(() =>
        this.zone.run(() => {
          this.updateView();
          this.highlightAttackIntervention();
        })
      )
    );
    this.subscriptions.add(
      this.session.syncDiscardPilesStep$.subscribe(({ player, opponent }) =>
        this.zone.run(() => {
          this.discardPileIds = { player, opponent };
          this.updateDiscardPiles();
        })
      )
    );
    this.subscriptions.add(
      this.interaction.viewChanged$.subscribe(() => this.zone.run(() => this.updateView()))
    );
  }

  /** Refreshes deck/discard pile state and all derived card highlights. */
  private updateView(): void {
    this.playerDeckSize = this.session.getPlayerState(true).deckSize;
    this.opponentDeckSize = this.session.getPlayerState(false).deckSize;
    this.updateDiscardPiles();
    this.updateHighlighting();
  }

  private updateDiscardPiles(): void {
    this.playerDiscardCount = this.discardPileIds.player.length;
    this.opponentDiscardCount = this.discardPileIds.opponent.length;
    this.playerDiscardTop = this.topDiscardCard(true);
    this.opponentDiscardTop = this.topDiscardCard(false);
  }

  /** Top discard pile card, skipping a maximized tactic preview still held up. */
  private topDiscardCard(ownedByPlayer: boolean): number {
    const ids = this.discardPileIds[ownedByPlayer ? 'player' : 'opponent'];
    const maximized = this.handCards.find(
      vm => vm.maximizedCardId != undefined && vm.data.ownedByPlayer == ownedByPlayer
    );
    if (ids.length == 0) return 0;
    let top = ids[ids.length - 1];
    if (maximized && maximized.maximizedCardId == top) {
      if (ids.length <= 1) return 0;
      top = ids[ids.length - 2];
    }
    return top;
  }

  /** Reconciles rendered stacks with the latest state, ported from the former scene's `updateCardStacks`. */
  private updateCardStacks(): void {
    const state = this.session.state;

    this.stacks.forEach(vm => {
      const newData = state.cardStacks.find(cs => cs.uuid == vm.data.uuid);
      if (newData) {
        vm.data = newData;
        // A stack that re-appears within its departure flight window is
        // re-adopted instead of continuing to fly away.
        vm.departing = false;
      } else {
        vm.departing = true;
      }
    });

    state.cardStacks
      .filter(cs => !this.stacks.some(vm => vm.data.uuid == cs.uuid))
      .forEach(cs => {
        const origin = this.resolveNewStackOrigin(cs);
        this.stacks.push(this.makeStackVM(cs, origin));
      });

    this.stacks = this.stacks.filter(
      vm => vm.departing || state.cardStacks.some(cs => cs.uuid == vm.data.uuid)
    );
  }

  /**
   * Resolves the creation placement of a new stack: the maximized tactic
   * preview (matched by card id) or the played hand card (matched by uuid).
   * The consumed hand card view model is removed immediately.
   */
  private resolveNewStackOrigin(stack: ClientCardStack): CardPlacement | undefined {
    const maximized = this.handCards.find(vm => vm.maximizedCardId != undefined);
    if (maximized && maximized.maximizedCardId == stack.cards[0].id) {
      const origin = this.handComponentMap.get(maximized.data.uuid)?.getPlacement();
      this.handCards = this.handCards.filter(vm => vm != maximized);
      return origin;
    }
    const handVM = this.handCards.find(vm => vm.data.uuid == stack.uuid && !vm.flightTarget);
    if (handVM) {
      const origin = this.handComponentMap.get(handVM.data.uuid)?.getPlacement();
      this.handCards = this.handCards.filter(vm => vm != handVM);
      return origin;
    }
    return undefined;
  }

  /** Reconciles rendered hand cards with the latest state, ported from the former `updateHandCards`. */
  private updateHandCards(): void {
    const state = this.session.state;
    this.discardMaximizedTacticCard();

    const eventFor = (uuid: string): ClientEvent | undefined => this.session.getCardMovementEvent(uuid);

    this.handCards.forEach(vm => {
      if (vm.flightTarget) return;
      const inState = (vm.data.ownedByPlayer ? state.player.hand : state.opponent.hand).find(
        h => h.uuid == vm.data.uuid
      );
      if (vm.data.uuid == state.highlightCardUUID) {
        vm.maximizedCardId = state.highlightCardId ?? vm.data.cardId;
      } else if (inState) {
        vm.data = inState;
        vm.maximizedCardId = undefined;
      } else {
        const event = eventFor(vm.data.uuid);
        if (event?.type == EventType.Discard) {
          vm.flightTarget = this.flightPlacement(event.playerEvent, false);
        }
        // Without a discard event the card was attached to a card stack
        // during the board update step and is removed by the filter below.
      }
    });

    const newCards = [true, false].flatMap(ownedByPlayer => {
      const hand = this.session.getPlayerState(ownedByPlayer).hand;
      return hand.filter(card => !this.handCards.some(vm => vm.data.uuid == card.uuid));
    });
    newCards.forEach(card => {
      this.handCards.push({
        data: card,
        highlight: 'none',
        originPlacement: this.deckPlacement(card.ownedByPlayer),
        maximizedCardId:
          card.uuid == state.highlightCardUUID ? (state.highlightCardId ?? card.cardId) : undefined
      });
    });

    this.handCards = this.handCards.filter(vm => {
      const hand = vm.data.ownedByPlayer ? state.player.hand : state.opponent.hand;
      return vm.flightTarget || hand.some(h => h.uuid == vm.data.uuid);
    });
  }

  /**
   * Flies the maximized tactic card preview to its owner's discard pile once
   * the intervention window ended.
   */
  protected discardMaximizedTacticCard(): boolean {
    const maximized = this.handCards.find(vm => vm.maximizedCardId != undefined && !vm.flightTarget);
    if (!maximized) return false;
    if (this.session.state.intervention) return true;
    maximized.flightTarget = this.flightPlacement(maximized.data.ownedByPlayer, false);
    maximized.maximizedCardId = undefined;
    return true;
  }

  /** Recomputes all derived highlight states, ported from the former `updateHighlighting`. */
  private updateHighlighting(): void {
    this.handCards.forEach(vm => {
      if (vm.data.ownedByPlayer) {
        vm.highlight = this.interaction.getHandCardHighlight(vm.data);
      } else {
        vm.highlight = 'none';
      }
    });
    this.stacks.forEach(vm => {
      if (vm.departing) return;
      const { stackHighlight, cardHighlights } = this.interaction.getCardStackHighlight(vm.data);
      vm.stackHighlight = stackHighlight;
      vm.cardHighlights = cardHighlights;
    });
  }

  /**
   * Marks the attacker's weapon card and the target stack of an attack
   * intervention as selected, overriding derived highlights.
   */
  private highlightAttackIntervention(): void {
    const intervention = this.session.state.intervention?.attack;
    if (!intervention) return;
    const source = this.stacks.find(vm => vm.data.uuid == intervention.sourceRootUUID);
    if (source) {
      source.cardHighlights = new Map(source.cardHighlights).set(intervention.sourceSubUUID, 'selected');
    }
    const target = this.stacks.find(vm => vm.data.uuid == intervention.targetUUID);
    if (target) {
      target.stackHighlight = 'selected';
    }
  }

  /** Plays the attack animation: collapse, attacker flash, and target damage FX. */
  private animateAttack(attack: ClientAttack): void {
    this.stackComponents?.forEach(component => component.collapseForAttack());
    const attacker = this.stacks.find(vm => vm.data.uuid == attack.sourceRootUUID);
    if (attacker && !attacker.data.ownedByPlayer) {
      this.stackComponentMap.get(attacker.data.uuid)?.animateAttackCard(attack.sourceSubUUID);
    }
    const target = this.stacks.find(vm => vm.data.uuid == attack.targetUUID);
    if (target) {
      this.animateDamage(this.stackComponentMap.get(target.data.uuid), attack);
    }
  }

  private animateDamage(targetStack: CardStackComponent | undefined, attack: ClientAttack): void {
    const baseCard = targetStack?.stack.cards[0];
    const placement = baseCard ? targetStack?.getCardPlacement(baseCard.uuid) : undefined;
    const position = placement?.position;
    if (!position) return;
    this.fx.burstAt(position.x, position.y, attack);
    let index = 0;
    DAMAGE_KEYS.forEach(({ key, color }) => {
      const value = attack[key];
      if (key != 'damage' && value <= 0) return;
      const spawnDelay = animationConfig.attack.indicator.spawnInterval * index++;
      this.scheduleTracked(spawnDelay, () => {
        const id = ++this.damageNumberId;
        this.damageNumbers.push({ id, value, color, position });
        this.scheduleTracked(animationConfig.attack.indicator.duration, () => {
          this.damageNumbers = this.damageNumbers.filter(n => n.id != id);
        });
      });
    });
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

  /**
   * Spreads the player's hand fan around the hovered card. Opponent hand cards
   * stay in place, as in the former board renderer.
   */
  protected onHandCardHover(ownedByPlayer: boolean, index: number): void {
    if (!ownedByPlayer) return;
    this.handComponents?.forEach(component => {
      if (component.data.ownedByPlayer) component.expandFromHover(index);
    });
  }

  /** Collapses the player's hand fan back to its rest slots. */
  protected onHandCardLeave(): void {
    this.handComponents?.forEach(component => {
      if (component.data.ownedByPlayer) component.collapseFromHover();
    });
  }

  /** Removes a stack whose departure flights all finished. */
  protected onStackDeparted(vm: StackVM): void {
    this.stacks = this.stacks.filter(s => s != vm);
  }

  /** Removes a hand card whose discard/retract flight finished. */
  protected onHandCardDeparted(vm: HandCardVM): void {
    this.handCards = this.handCards.filter(h => h != vm);
  }

  private makeStackVM(stack: ClientCardStack, origin?: CardPlacement): StackVM {
    const vm: StackVM = {
      data: stack,
      origin,
      departing: false,
      stackHighlight: 'none',
      cardHighlights: new Map(),
      resolver: this.resolverFor(stack.ownedByPlayer)
    };
    return vm;
  }

  private resolverFor(ownedByPlayer: boolean): StackCardResolver {
    let resolver = this.resolverCache.get(ownedByPlayer ? 'player' : 'opponent');
    if (!resolver) {
      resolver = {
        origin: (card: ClientCard) => {
          const handVM = this.handCards.find(vm => vm.data.uuid == card.uuid && !vm.flightTarget);
          return handVM
            ? this.handComponentMap.get(handVM.data.uuid)?.getPlacement()
            : this.deckPlacement(ownedByPlayer);
        },
        flightTarget: (card: ClientCard) => {
          const event = this.session.getCardMovementEvent(card.uuid);
          const toDeck = event?.type == EventType.Retract;
          if (toDeck) this.session.markRetractCardsExist();
          const owner = event?.playerEvent ?? ownedByPlayer;
          return { placement: this.flightPlacement(owner, toDeck) };
        }
      };
      this.resolverCache.set(ownedByPlayer ? 'player' : 'opponent', resolver);
    }
    return resolver;
  }

  /**
   * Placement of a deck or discard pile slot: the pile components report
   * their live projected DOM position, and the layout constant is projected
   * as a fallback for piles not (yet) rendered, e.g. an empty discard pile.
   */
  private pilePlacement(ownedByPlayer: boolean, kind: 'deck' | 'discardPile'): CardPlacement {
    const piles = ownedByPlayer ? PILE_POSITIONS.player : PILE_POSITIONS.opponent;
    const component =
      kind == 'deck'
        ? ownedByPlayer
          ? this.playerDeck
          : this.opponentDeck
        : ownedByPlayer
          ? this.playerDiscard
          : this.opponentDiscard;
    const position = component?.stagePosition() ?? projectStagePoint({ ...piles[kind] }, CARD_DISTANCE.board);
    return {
      position,
      scale: projectedScale(CARD_DISTANCE.board),
      tilt: CARD_TILT.board,
      angle: ownedByPlayer ? 0 : 180,
      depth: kind == 'deck' ? CARD_DEPTH.handCard : CARD_DEPTH.discardCard
    };
  }

  /** Discard or deck flight placement: flights render above the board while en route. */
  private flightPlacement(ownedByPlayer: boolean, toDeck: boolean): CardPlacement {
    const placement = this.pilePlacement(ownedByPlayer, toDeck ? 'deck' : 'discardPile');
    return { ...placement, depth: CARD_DEPTH.discardCard };
  }

  private deckPlacement(ownedByPlayer: boolean): CardPlacement {
    return this.pilePlacement(ownedByPlayer, 'deck');
  }

  private discardPlacement(ownedByPlayer: boolean): CardPlacement {
    return this.pilePlacement(ownedByPlayer, 'discardPile');
  }

  private rebuildStackComponentMap(): void {
    this.stackComponentMap.clear();
    this.stackComponents?.forEach((component, index) => {
      const vm = this.stacks[index];
      if (vm) this.stackComponentMap.set(vm.data.uuid, component);
    });
  }

  private rebuildHandComponentMap(): void {
    this.handComponentMap.clear();
    this.handComponents?.forEach((component, index) => {
      const vm = this.handCards[index];
      if (vm) this.handComponentMap.set(vm.data.uuid, component);
    });
  }
}
