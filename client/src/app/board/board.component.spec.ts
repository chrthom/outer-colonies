import { ComponentFixture, TestBed } from '@angular/core/testing';
import { EventType, TurnPhase, Zone } from '@shared/config/enums';
import {
  ClientAttack,
  ClientCard,
  ClientCardStack,
  ClientEvent,
  ClientHandCard,
  ClientState,
  emptyClientState
} from '@shared/interfaces/client_state';
import { animationConfig } from '../config/animation';
import { FxService } from '../fx/fx_service';
import { AssetPreloaderService, IMAGE_LOADER } from '../services/asset_preloader_service';
import { GameSessionService } from '../services/game_session_service';
import { SchedulerService } from '../services/scheduler_service';
import { SocketService } from '../socket_service';
import { cardTransformPosition, cardTransformScale } from '../testing/card_transforms';
import {
  makeManualScheduler,
  makeSocketStub,
  ManualScheduler,
  SocketStub
} from '../testing/game_service_stubs';
import { CARD_DISTANCE, PILE_POSITIONS, projectStagePoint, projectedScale } from './board_layout';
import { BoardComponent } from './board.component';

function makeCard(over: Partial<ClientCard> = {}): ClientCard {
  return {
    uuid: `card-${Math.random().toString(36).slice(2, 8)}`,
    id: 1,
    index: 0,
    battleReady: true,
    retractable: false,
    insufficientEnergy: false,
    ...over
  };
}

function makeStack(uuid: string, cards: ClientCard[], over: Partial<ClientCardStack> = {}): ClientCardStack {
  return {
    uuid,
    zone: Zone.Colony,
    cards,
    index: 0,
    zoneCardsNum: 1,
    ownedByPlayer: true,
    missionReady: false,
    interceptionReady: false,
    attributes: [],
    ...over
  };
}

function makeHandCard(over: Partial<ClientHandCard> = {}): ClientHandCard {
  return {
    uuid: `hand-${Math.random().toString(36).slice(2, 8)}`,
    cardId: 42,
    index: 0,
    playable: true,
    validTargets: [],
    ownedByPlayer: true,
    optionsToSelect: 0,
    ...over
  };
}

function makeAttack(over: Partial<ClientAttack> = {}): ClientAttack {
  return {
    sourceRootUUID: 'attacker',
    sourceSubUUID: 'attacker-weapon',
    targetUUID: 'target-stack',
    pointDefense: 0,
    shield: 0,
    armour: 0,
    damage: 0,
    ...over
  };
}

function stateWith(over: Partial<ClientState>): ClientState {
  return structuredClone({ ...emptyClientState, ...over });
}

describe('BoardComponent', () => {
  let fixture: ComponentFixture<BoardComponent>;
  let socket: SocketStub;
  let scheduler: ManualScheduler;
  let session: GameSessionService;
  let fxBurstAt: jasmine.Spy;

  beforeEach(async () => {
    socket = makeSocketStub();
    scheduler = makeManualScheduler();
    fxBurstAt = jasmine.createSpy('fx.burstAt');

    TestBed.configureTestingModule({
      imports: [BoardComponent],
      providers: [
        { provide: SocketService, useValue: socket },
        { provide: SchedulerService, useValue: scheduler },
        {
          provide: IMAGE_LOADER,
          useValue: async () => new Image()
        },
        {
          provide: FxService,
          useValue: {
            burstAt: fxBurstAt,
            gameOverBurst: jasmine.createSpy('fx.gameOverBurst'),
            attach: () => {},
            detach: () => {},
            resize: () => {}
          }
        }
      ]
    });
    session = TestBed.inject(GameSessionService);
    TestBed.inject(AssetPreloaderService); // instantiate once for all specs

    session.initMatch({ preloadCardIds: [] });
    fixture = TestBed.createComponent(BoardComponent);
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
    await fixture.whenStable(); // wait for preloadMatch and session start
    expect(socket.emitReady).toHaveBeenCalled();
  });

  afterEach(() => {
    document.body.removeChild(fixture.nativeElement);
  });

  /** Applies a state and fires the sequencer delays without an attack. */
  function applyState(state: ClientState): void {
    socket.state$.next(state);
    scheduler.fire(0); // board step
    scheduler.fire(0); // hand step + view step
    scheduler.fire(animationConfig.duration.move); // discard piles step
    fixture.detectChanges();
  }

  function root(): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  function handCards(): HTMLElement[] {
    return Array.from(root().querySelectorAll('app-hand-card app-board-card .board-card'));
  }

  function stackElements(): Element[] {
    return Array.from(root().querySelectorAll('app-card-stack'));
  }

  /**
   * Finishes all board card animations and waits for their async finish
   * events, so committed placement state is observable afterwards.
   */
  async function finishAllAnimations(): Promise<void> {
    const animations = Array.from(root().querySelectorAll<HTMLElement>('.board-card'))
      .flatMap(element => element.getAnimations())
      .filter(animation => animation.playState != 'finished');
    const finished = Promise.all(animations.map(animation => animation.finished.catch(() => undefined)));
    animations.forEach(animation => animation.finish());
    await finished;
  }

  it('renders zone markers and piles for both players from the initial state', () => {
    applyState(
      stateWith({
        player: {
          ...emptyClientState.player,
          deckSize: 20,
          discardPileIds: [42],
          hand: [makeHandCard()]
        },
        opponent: {
          ...emptyClientState.opponent,
          deckSize: 15,
          discardPileIds: []
        }
      })
    );

    expect(root().querySelectorAll('.zone-caption').length).toBe(5);
    expect(root().querySelectorAll('.zone-corner').length).toBe(20);
    // Two deck piles plus one visible discard pile (opponent pile is empty).
    expect(root().querySelectorAll('app-deck-pile').length).toBe(2);
    expect(root().querySelectorAll('app-discard-pile app-board-card').length).toBe(1);
    const values = Array.from(root().querySelectorAll<HTMLElement>('.value-text')).map(el => el.textContent);
    expect(values).toContain('15');
    expect(values).toContain('20');
  });

  it('draws new hand cards from the deck and drops played cards from the hand', async () => {
    const played = makeHandCard({ uuid: 'played-hand-card', cardId: 11, index: 0 });
    applyState(stateWith({ player: { ...emptyClientState.player, hand: [played], deckSize: 20 } }));
    await finishAllAnimations();
    fixture.detectChanges();

    expect(handCards().length).toBe(1);

    // The hand card is played onto the board: it becomes a stack with the same uuid.
    const stackCard = makeCard({ uuid: 'played-hand-card', id: 11 });
    applyState(
      stateWith({
        cardStacks: [makeStack('played-hand-card', [stackCard])],
        player: { ...emptyClientState.player, hand: [] }
      })
    );

    expect(stackElements().length).toBe(1);
    expect(handCards().length).toBe(0);

    // The stack's first card started at the hand card's projected position.
    const stackCardElement = root().querySelector<HTMLElement>('app-card-stack app-board-card .board-card')!;
    const frames = (stackCardElement.getAnimations()[0]!.effect as KeyframeEffect).getKeyframes();
    const handSlot = projectStagePoint(
      { x: (2370 / 2400) * 100, y: (1220 / 1350) * 100 },
      CARD_DISTANCE.board
    );
    expect(cardTransformPosition(String(frames[0]['transform'])).x).toBeCloseTo(handSlot.x, 2);
  });

  it('spreads only the player hand fan on hover, leaving opponent hand cards in place', async () => {
    applyState(
      stateWith({
        player: {
          ...emptyClientState.player,
          hand: [makeHandCard({ index: 0 }), makeHandCard({ index: 1 })]
        },
        opponent: {
          ...emptyClientState.opponent,
          hand: [makeHandCard({ index: 0, ownedByPlayer: false })]
        }
      })
    );
    await finishAllAnimations();
    fixture.detectChanges();

    const handEls = Array.from(root().querySelectorAll<HTMLElement>('app-hand-card'));
    // Player hand cards render before opponent hand cards.
    const playerBoardCard = handEls[0].querySelector<HTMLElement>('.board-card')!;
    const opponentBoardCard = handEls[handEls.length - 1].querySelector<HTMLElement>('.board-card')!;

    handEls[0].querySelector<HTMLElement>('.card-face')!.dispatchEvent(new PointerEvent('pointerenter'));

    const runningAnimations = (element: HTMLElement) =>
      element.getAnimations().filter(animation => animation.playState != 'finished');
    expect(runningAnimations(playerBoardCard).length).toBeGreaterThan(0);
    expect(runningAnimations(opponentBoardCard).length).toBe(0);
  });

  it('flies discarded hand cards to the discard pile and removes them after landing', async () => {
    const discarded = makeHandCard({ uuid: 'discard-me', cardId: 7, index: 0 });
    applyState(stateWith({ player: { ...emptyClientState.player, hand: [discarded], deckSize: 10 } }));
    await finishAllAnimations();
    fixture.detectChanges();

    const event: ClientEvent = { type: EventType.Discard, playerEvent: true, oldUUID: 'discard-me' };
    applyState(
      stateWith({
        events: [event],
        player: { ...emptyClientState.player, hand: [], discardPileIds: [7] }
      })
    );

    // The departing hand card is still rendered and flies to the discard pile.
    expect(handCards().length).toBe(1);
    const frames = (handCards()[0].getAnimations()[0]!.effect as KeyframeEffect).getKeyframes();
    const discardSlot = projectStagePoint({ ...PILE_POSITIONS.player.discardPile }, CARD_DISTANCE.board);
    expect(cardTransformPosition(String(frames[frames.length - 1]['transform'])).x).toBeCloseTo(
      discardSlot.x,
      1
    );

    await finishAllAnimations();
    fixture.detectChanges();

    expect(handCards().length).toBe(0);
  });

  it('animates attacks with an FX burst and floating damage numbers on the target', async () => {
    const attackerWeapon = makeCard({ uuid: 'attacker-weapon', index: 0 });
    const targetCard = makeCard({ uuid: 'target-card', index: 0 });
    applyState(
      stateWith({
        cardStacks: [
          makeStack('attacker', [attackerWeapon], { ownedByPlayer: true }),
          makeStack('target-stack', [targetCard], { ownedByPlayer: false, index: 0 })
        ]
      })
    );
    await finishAllAnimations();
    fixture.detectChanges();

    socket.state$.next(
      stateWith({
        cardStacks: [
          makeStack('attacker', [attackerWeapon], { ownedByPlayer: true }),
          makeStack('target-stack', [targetCard], { ownedByPlayer: false })
        ],
        battle: { ...emptyClientState.battle, recentAttack: makeAttack({ shield: 2, damage: 3 }) }
      })
    );

    // The first damage number spawns without delay, the second staggered.
    scheduler.fire(0);
    fixture.detectChanges();

    expect(fxBurstAt).toHaveBeenCalledWith(jasmine.any(Number), jasmine.any(Number), jasmine.anything());
    expect(root().querySelectorAll('.damage-number').length).toBe(1);

    scheduler.fire(animationConfig.attack.indicator.spawnInterval * 3);
    fixture.detectChanges();

    const numbers = Array.from(root().querySelectorAll<HTMLElement>('.damage-number'));
    expect(numbers.length).toBe(2); // shield and damage
    expect(numbers.map((n: Element) => n.textContent)).toContain('3');

    // Numbers fade out after their duration.
    scheduler.fire(animationConfig.attack.indicator.duration);
    fixture.detectChanges();
    expect(root().querySelectorAll('.damage-number').length).toBe(0);
  });

  it('maximizes a highlighted tactic card and discards it once the highlight ends', async () => {
    const tactic = makeHandCard({ uuid: 'tactic-card', cardId: 77, index: 0 });
    applyState(stateWith({ player: { ...emptyClientState.player, hand: [tactic] } }));
    await finishAllAnimations();
    fixture.detectChanges();

    applyState(
      stateWith({
        player: { ...emptyClientState.player, hand: [tactic] },
        highlightCardUUID: 'tactic-card',
        highlightCardId: 77
      })
    );

    const maximizedFrames = (handCards()[0].getAnimations()[0]!.effect as KeyframeEffect).getKeyframes();
    const maximizedTransform = String(maximizedFrames[maximizedFrames.length - 1]['transform']);
    expect(cardTransformScale(maximizedTransform)).toBeCloseTo(projectedScale(CARD_DISTANCE.near), 3);

    // Once the highlight is gone the preview flies to the discard pile.
    applyState(stateWith({ player: { ...emptyClientState.player, hand: [], discardPileIds: [77] } }));
    const flightFrames = (handCards()[0].getAnimations()[0]!.effect as KeyframeEffect).getKeyframes();
    const discardSlot = projectStagePoint({ ...PILE_POSITIONS.player.discardPile }, CARD_DISTANCE.board);
    expect(cardTransformPosition(String(flightFrames[flightFrames.length - 1]['transform'])).x).toBeCloseTo(
      discardSlot.x,
      1
    );

    await finishAllAnimations();
    fixture.detectChanges();
    expect(handCards().length).toBe(0);
  });

  it('highlights playable hand cards while the player may act', () => {
    const playable = makeHandCard({ uuid: 'playable', playable: true });
    const unplayable = makeHandCard({ uuid: 'unplayable', playable: false, index: 1 });
    applyState(
      stateWith({
        playerPendingAction: true,
        playerIsActive: true,
        turnPhase: TurnPhase.Build,
        player: { ...emptyClientState.player, hand: [playable, unplayable] }
      })
    );

    const highlights = handCards().map(element => element.className);
    expect(highlights[0]).toContain('highlight-selectable');
    expect(highlights[1]).not.toContain('highlight-selectable');
  });

  it('removes departed stacks from the board once their flights complete', async () => {
    const card = makeCard({ uuid: 'stack-card', id: 5 });
    applyState(stateWith({ cardStacks: [makeStack('vanishing', [card])] }));
    await finishAllAnimations();
    fixture.detectChanges();

    expect(stackElements().length).toBe(1);

    applyState(stateWith({ cardStacks: [] }));

    // Still rendered while the flight runs.
    expect(stackElements().length).toBe(1);

    await finishAllAnimations();
    fixture.detectChanges();

    expect(stackElements().length).toBe(0);
  });

  it('re-adopts a stack that re-appears while its departure flight is running', async () => {
    const card = makeCard({ uuid: 'stack-card', id: 5 });
    applyState(stateWith({ cardStacks: [makeStack('reappearing', [card])] }));
    await finishAllAnimations();
    fixture.detectChanges();

    applyState(stateWith({ cardStacks: [] }));
    // Still rendered while the departure flight runs.
    expect(stackElements().length).toBe(1);

    // The stack re-appears in the state before the flight finishes.
    applyState(stateWith({ cardStacks: [makeStack('reappearing', [card])] }));
    await finishAllAnimations();
    fixture.detectChanges();

    // The re-appeared stack stays rendered instead of being removed by the
    // stale departure, and its card is back in the stack.
    expect(stackElements().length).toBe(1);
    expect(root().querySelectorAll('app-card-stack app-board-card').length).toBe(1);
  });
});

describe('BoardComponent destroyed during preload', () => {
  let socket: SocketStub;
  let resolveLoad: (image: HTMLImageElement | undefined) => void;

  beforeEach(() => {
    socket = makeSocketStub();
    // All image loads share one deferred promise the spec resolves by hand.
    const pendingLoad = new Promise<HTMLImageElement | undefined>(resolve => {
      resolveLoad = resolve;
    });
    TestBed.configureTestingModule({
      imports: [BoardComponent],
      providers: [
        { provide: SocketService, useValue: socket },
        { provide: SchedulerService, useValue: makeManualScheduler() },
        { provide: IMAGE_LOADER, useValue: () => pendingLoad },
        {
          provide: FxService,
          useValue: {
            burstAt: () => {},
            gameOverBurst: () => {},
            attach: () => {},
            detach: () => {},
            resize: () => {}
          }
        }
      ]
    });
    TestBed.inject(GameSessionService).initMatch({ preloadCardIds: [1] });
  });

  it('does not bind services or start the session when destroyed mid-preload', async () => {
    const fixture = TestBed.createComponent(BoardComponent);
    fixture.detectChanges(); // starts the async board setup and the pending preload
    fixture.destroy(); // the player leaves the match while card images are still loading

    resolveLoad(new Image()); // the preload finishes after the board is gone
    await new Promise(resolve => setTimeout(resolve, 0)); // runs the late continuation

    expect(socket.emitReady).not.toHaveBeenCalled();
  });
});
