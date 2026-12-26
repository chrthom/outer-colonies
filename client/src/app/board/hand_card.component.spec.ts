import { Component, ViewChild } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ClientHandCard } from '@shared/interfaces/client_state';
import { GameInteractionService } from '../services/game_interaction_service';
import { SchedulerService } from '../services/scheduler_service';
import { SocketService } from '../socket_service';
import { cardTransformPosition, cardTransformScale } from '../testing/card_transforms';
import { makeManualScheduler, makeSocketStub } from '../testing/game_service_stubs';
import {
  CARD_DISTANCE,
  CardPlacement,
  handCardPosition,
  PILE_POSITIONS,
  projectStagePoint,
  projectedScale
} from './board_layout';
import { HandCardComponent } from './hand_card.component';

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

const DECK_PLACEMENT: CardPlacement = {
  position: { x: PILE_POSITIONS.player.deck.x, y: PILE_POSITIONS.player.deck.y },
  scale: 1,
  tilt: 30,
  angle: 0,
  depth: 50
};

/** Projected hand slot position of a hand card, as rendered on the stage. */
function projectedHandPosition(card: ClientHandCard, handSize: number) {
  return projectStagePoint(handCardPosition(card, handSize), CARD_DISTANCE.board);
}

@Component({
  imports: [HandCardComponent],
  template: `
    <app-hand-card
      #card
      [data]="data"
      [handSize]="handSize"
      [highlight]="highlight"
      [originPlacement]="origin"
      [maximizedCardId]="maximizedCardId"
      [flightTarget]="flightTarget"
      (cardClick)="clicked = true"
      (departed)="departedCount = departedCount + 1"
    />
  `
})
class TestHostComponent {
  data: ClientHandCard = makeHandCard();
  handSize = 1;
  highlight: 'none' | 'disabled' | 'selectable' | 'selected' = 'none';
  origin: CardPlacement = DECK_PLACEMENT;
  maximizedCardId?: number;
  flightTarget?: CardPlacement;
  clicked = false;
  departedCount = 0;

  @ViewChild('card') card?: HandCardComponent;
}

describe('HandCardComponent', () => {
  let fixture: ComponentFixture<TestHostComponent>;
  let host: TestHostComponent;
  let interaction: GameInteractionService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [TestHostComponent],
      providers: [
        { provide: SocketService, useValue: makeSocketStub() },
        { provide: SchedulerService, useValue: makeManualScheduler() }
      ]
    });
    interaction = TestBed.inject(GameInteractionService);
    spyOn(interaction, 'clickHandCard');

    fixture = TestBed.createComponent(TestHostComponent);
    document.body.appendChild(fixture.nativeElement);
    host = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => {
    document.body.removeChild(fixture.nativeElement);
  });

  function cardElement(): HTMLElement {
    return fixture.nativeElement.querySelector('app-board-card .board-card')!;
  }

  /**
   * Finishes the card element's running animations and awaits their
   * finished promises, so committed placement state is observable afterwards.
   */
  async function finishAnimations(): Promise<void> {
    const animations = cardElement()
      .getAnimations()
      .filter(animation => animation.playState != 'finished');
    const finished = Promise.all(animations.map(animation => animation.finished.catch(() => undefined)));
    animations.forEach(animation => animation.finish());
    await finished;
  }

  function finalKeyframe(): string {
    const animations = cardElement().getAnimations();
    expect(animations.length).toBeGreaterThan(0);
    const frames = (animations[animations.length - 1].effect as KeyframeEffect).getKeyframes();
    return String(frames[frames.length - 1]['transform']);
  }

  it('draws the card from the deck into its hand slot', () => {
    const slot = projectedHandPosition(host.data, host.handSize);
    const frames = (cardElement().getAnimations()[0]!.effect as KeyframeEffect).getKeyframes();

    // The draw starts at the deck placement.
    const origin = cardTransformPosition(String(frames[0]['transform']));
    expect(origin.x).toBeCloseTo(DECK_PLACEMENT.position.x, 2);
    expect(origin.y).toBeCloseTo(DECK_PLACEMENT.position.y, 2);
    const drawn = cardTransformPosition(finalKeyframe());
    expect(drawn.x).toBeCloseTo(slot.x, 2);
    expect(drawn.y).toBeCloseTo(slot.y, 2);
    expect(finalKeyframe()).toContain('rotateX(5deg)'); // neutral hand tilt
    expect(cardTransformScale(finalKeyframe())).toBeCloseTo(projectedScale(CARD_DISTANCE.board), 4);
  });

  it('shows the card back side for opponent hand cards', () => {
    host.data = makeHandCard({ ownedByPlayer: false });
    fixture.detectChanges();

    const face = cardElement().querySelector<HTMLImageElement>('.card-face');
    expect(face?.src).toContain('/cards/0.png');
  });

  it('tweens to the updated slot when the hand is reshuffled', () => {
    const second = makeHandCard({ uuid: 'second', index: 1 });
    host.data = second;
    host.handSize = 2;
    fixture.detectChanges();

    expect(cardTransformPosition(finalKeyframe()).x).toBeCloseTo(projectedHandPosition(second, 2).x, 2);
  });

  it('emits the hand card click intent through the interaction service', () => {
    const face = cardElement().querySelector<HTMLElement>('.card-face')!;
    face.dispatchEvent(new PointerEvent('pointerdown', { button: 0 }));

    expect(interaction.clickHandCard).toHaveBeenCalledWith(host.data.uuid);
  });

  it('emits the click to the board while it is the maximized tactic preview', () => {
    host.maximizedCardId = 42;
    fixture.detectChanges();

    // Maximized preview scale from the former camera's near distance.
    expect(cardTransformScale(finalKeyframe())).toBeCloseTo(projectedScale(CARD_DISTANCE.near), 4);
    expect(finalKeyframe()).toContain('rotateX(5deg)');

    const face = cardElement().querySelector<HTMLElement>('.card-face')!;
    face.dispatchEvent(new PointerEvent('pointerdown', { button: 0 }));

    expect(interaction.clickHandCard).not.toHaveBeenCalled();
    expect(host.clicked).toBeTrue();
  });

  it('flies to the flight target and emits departed after landing', async () => {
    await finishAnimations();

    host.flightTarget = {
      position: { x: PILE_POSITIONS.player.discardPile.x, y: PILE_POSITIONS.player.discardPile.y },
      scale: 1,
      tilt: 30,
      angle: 0,
      depth: 40
    };
    fixture.detectChanges();

    const flightTarget = cardTransformPosition(finalKeyframe());
    expect(flightTarget.x).toBeCloseTo(PILE_POSITIONS.player.discardPile.x, 2);
    expect(host.departedCount).toBe(0);

    await finishAnimations();

    expect(host.departedCount).toBe(1);
  });

  it('spreads the fan from a hovered sibling card and collapses again', () => {
    cardElement()
      .getAnimations()
      .forEach(animation => animation.finish());

    host.card?.expandFromHover(1); // another sibling is hovered
    const spread = finalKeyframe();

    host.card?.collapseFromHover();
    const collapsed = finalKeyframe();

    expect(spread).not.toBe(collapsed);
    expect(cardTransformPosition(collapsed).x).toBeCloseTo(
      projectedHandPosition(host.data, host.handSize).x,
      2
    );
  });
});
