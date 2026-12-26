import { Component, ViewChild } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Zone } from '@shared/config/enums';
import { ClientCard, ClientCardStack } from '@shared/interfaces/client_state';
import { animationConfig } from '../config/animation';
import { GameInteractionService } from '../services/game_interaction_service';
import { SchedulerService } from '../services/scheduler_service';
import { SocketService } from '../socket_service';
import { cardTransformPosition } from '../testing/card_transforms';
import { makeManualScheduler, makeSocketStub, ManualScheduler } from '../testing/game_service_stubs';
import { CARD_DISTANCE, CardPlacement, projectStagePoint, stackCardExpandedPosition } from './board_layout';
import { CardFlightTarget, CardStackComponent, StackCardResolver } from './card_stack.component';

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

function makeStack(cards: ClientCard[], over: Partial<ClientCardStack> = {}): ClientCardStack {
  return {
    uuid: 'stack-uuid',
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

const DECK_PLACEMENT: CardPlacement = {
  position: { x: 82.7, y: 68.9 },
  scale: 1,
  tilt: 30,
  angle: 0,
  depth: 50
};

const DISCARD_PLACEMENT: CardPlacement = {
  position: { x: 91.25, y: 68.9 },
  scale: 1,
  tilt: 30,
  angle: 0,
  depth: 40
};

@Component({
  imports: [CardStackComponent],
  template: `
    <app-card-stack
      #stack
      [stack]="stackData"
      [origin]="origin"
      [cardResolver]="resolver"
      [departing]="departing"
      [stackHighlight]="stackHighlight"
      (departed)="departedCount = departedCount + 1"
    />
  `
})
class TestHostComponent {
  stackData: ClientCardStack = makeStack([]);
  origin?: CardPlacement;
  resolver: StackCardResolver = {
    origin: () => DECK_PLACEMENT,
    flightTarget: () => ({ placement: DISCARD_PLACEMENT })
  };
  departing = false;
  stackHighlight: 'none' | 'disabled' | 'selectable' | 'selected' = 'none';
  departedCount = 0;

  @ViewChild('stack') stack?: CardStackComponent;
}

describe('CardStackComponent', () => {
  let fixture: ComponentFixture<TestHostComponent>;
  let host: TestHostComponent;
  let scheduler: ManualScheduler;
  let interaction: GameInteractionService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [TestHostComponent],
      providers: [
        { provide: SocketService, useValue: makeSocketStub() },
        { provide: SchedulerService, useValue: makeManualScheduler() }
      ]
    });
    scheduler = TestBed.inject(SchedulerService) as unknown as ManualScheduler;
    interaction = TestBed.inject(GameInteractionService);
    spyOn(interaction, 'retractCard');

    fixture = TestBed.createComponent(TestHostComponent);
    document.body.appendChild(fixture.nativeElement);
    host = fixture.componentInstance;
  });

  afterEach(() => {
    document.body.removeChild(fixture.nativeElement);
  });

  function cardElements(): HTMLElement[] {
    return Array.from(fixture.nativeElement.querySelectorAll('app-board-card .board-card'));
  }

  function animationsOf(element: HTMLElement): Animation[] {
    return element.getAnimations();
  }

  /**
   * Finishes the elements' running animations and awaits their
   * finished promises, so committed placement state is observable afterwards.
   */
  async function finishAnimations(...elements: HTMLElement[]): Promise<void> {
    const animations = elements
      .flatMap(element => animationsOf(element))
      .filter(animation => animation.playState != 'finished');
    const finished = Promise.all(animations.map(animation => animation.finished.catch(() => undefined)));
    animations.forEach(animation => animation.finish());
    await finished;
  }

  function finalKeyframe(element: HTMLElement): string {
    const animations = animationsOf(element);
    expect(animations.length).toBeGreaterThan(0);
    const frames = (animations[animations.length - 1].effect as KeyframeEffect).getKeyframes();
    return String(frames[frames.length - 1]['transform']);
  }

  it('renders one board card per stack card and animates into the slots', () => {
    const first = makeCard({ uuid: 'first', index: 0 });
    host.stackData = makeStack([first]);
    fixture.detectChanges();

    expect(cardElements().length).toBe(1);
    expect(cardTransformPosition(finalKeyframe(cardElements()[0])).x).toBeCloseTo(36.875, 3);
  });

  it('starts the first card at the origin placement on stack creation', () => {
    host.origin = {
      position: { x: 98.75, y: 90.37 },
      scale: 1,
      tilt: 5,
      angle: -5,
      depth: 50
    };
    host.stackData = makeStack([makeCard({ uuid: 'first', index: 0 })]);
    fixture.detectChanges();

    const animations = animationsOf(cardElements()[0]);
    const frames = (animations[0].effect as KeyframeEffect).getKeyframes();
    const origin = cardTransformPosition(String(frames[0]['transform']));
    expect(origin.x).toBeCloseTo(98.75, 3);
    expect(origin.y).toBeCloseTo(90.37, 3);
  });

  it('reconciles added cards in place and flies them in from their origin', () => {
    const first = makeCard({ uuid: 'first', index: 0 });
    host.stackData = makeStack([first]);
    fixture.detectChanges();

    const second = makeCard({ uuid: 'second', index: 1 });
    host.stackData = makeStack([first, second], { cards: [first, second] });
    fixture.detectChanges();

    const elements = cardElements();
    expect(elements.length).toBe(2);
    // The new card starts at the resolved deck origin.
    const frames = (animationsOf(elements[1])[0]!.effect as KeyframeEffect).getKeyframes();
    expect(cardTransformPosition(String(frames[0]['transform'])).x).toBeCloseTo(82.7, 3);
    // Both cards animate to their collapsed slots.
    expect(cardTransformPosition(finalKeyframe(elements[1])).x).toBeCloseTo(36.875, 3);
  });

  it('flies removed cards to their flight target and drops them after landing', async () => {
    const first = makeCard({ uuid: 'first', index: 0 });
    const second = makeCard({ uuid: 'second', index: 1 });
    host.stackData = makeStack([first, second]);
    fixture.detectChanges();
    await finishAnimations(...cardElements());
    fixture.detectChanges();

    host.stackData = makeStack([first]);
    fixture.detectChanges();

    expect(cardElements().length).toBe(2); // kept + departing card still rendered

    const departing = cardElements()[1];
    expect(cardTransformPosition(finalKeyframe(departing)).x).toBeCloseTo(91.25, 3); // discard pile target
    await finishAnimations(departing);
    fixture.detectChanges();

    expect(cardElements().length).toBe(1);
  });

  it('flies the whole stack away on departing and emits departed afterwards', async () => {
    host.stackData = makeStack([
      makeCard({ uuid: 'first', index: 0 }),
      makeCard({ uuid: 'second', index: 1 })
    ]);
    fixture.detectChanges();
    await finishAnimations(...cardElements());
    fixture.detectChanges();

    host.departing = true;
    fixture.detectChanges();

    expect(cardElements().length).toBe(2);
    const departingElements = cardElements();
    departingElements.forEach(element => {
      expect(cardTransformPosition(finalKeyframe(element)).x).toBeCloseTo(91.25, 3);
    });
    await finishAnimations(...departingElements);
    fixture.detectChanges();

    expect(cardElements().length).toBe(0);
    expect(host.departedCount).toBe(1);
  });

  it('expands on hover and collapses on leave', () => {
    const first = makeCard({ uuid: 'first', index: 0 });
    const second = makeCard({ uuid: 'second', index: 1 });
    host.stackData = makeStack([first, second]);
    fixture.detectChanges();
    cardElements().forEach(element => animationsOf(element).forEach(a => a.finish()));
    fixture.detectChanges();

    const face = cardElements()[0].querySelector<HTMLElement>('.card-face')!;
    face.dispatchEvent(new PointerEvent('pointerenter'));
    fixture.detectChanges();

    const expanded = finalKeyframe(cardElements()[0]);
    // The expanded slot position projected through the former camera.
    const expandedX = cardTransformPosition(expanded).x;
    expect(expandedX).toBeCloseTo(
      projectStagePoint(stackCardExpandedPosition(host.stackData, 0), CARD_DISTANCE.expanded).x,
      2
    );

    face.dispatchEvent(new PointerEvent('pointerleave'));
    fixture.detectChanges();

    expect(cardTransformPosition(finalKeyframe(cardElements()[0])).x).toBeCloseTo(36.875, 3);
  });

  it('shows retract buttons on hover for retractable cards and emits retracts on click', () => {
    const retractable = makeCard({ uuid: 'retractable', index: 0, retractable: true });
    host.stackData = makeStack([retractable]);
    fixture.detectChanges();

    const button = fixture.nativeElement.querySelector('app-retract-card-button button');
    expect(button.classList).not.toContain('shown');

    const face = cardElements()[0].querySelector<HTMLElement>('.card-face')!;
    face.dispatchEvent(new PointerEvent('pointerenter'));
    fixture.detectChanges();

    expect(button.classList).toContain('shown');
    button.click();
    expect(interaction.retractCard).toHaveBeenCalledWith('stack-uuid', 'retractable');
  });

  it('keeps critical retract buttons visible without hover', () => {
    const critical = makeCard({ uuid: 'critical', index: 0, retractable: true, insufficientEnergy: true });
    host.stackData = makeStack([critical]);
    fixture.detectChanges();

    const button = fixture.nativeElement.querySelector('app-retract-card-button button');
    expect(button.classList).toContain('shown');
    expect(button.classList).toContain('critical');
  });

  it('flashes an attacking card and restores the derived highlight after the attack window', () => {
    const first = makeCard({ uuid: 'first', index: 0 });
    host.stackData = makeStack([first]);
    fixture.detectChanges();
    cardElements().forEach(element => animationsOf(element).forEach(a => a.finish()));
    fixture.detectChanges();

    host.stack?.animateAttackCard('first');
    fixture.detectChanges();
    expect(cardElements()[0].classList).toContain('highlight-selected');

    scheduler.fire(animationConfig.duration.attack);
    fixture.detectChanges();
    expect(cardElements()[0].classList).not.toContain('highlight-selected');
  });

  it('applies per-card and stack highlights in the former update order', () => {
    const first = makeCard({ uuid: 'first', index: 0 });
    const second = makeCard({ uuid: 'second', index: 1 });
    host.stackData = makeStack([first, second]);
    fixture.detectChanges();
    cardElements().forEach(element => animationsOf(element).forEach(a => a.finish()));
    fixture.detectChanges();

    host.stackHighlight = 'selectable';
    fixture.detectChanges();
    cardElements().forEach(element => expect(element.classList).toContain('highlight-selectable'));

    host.stackHighlight = 'disabled';
    fixture.detectChanges();
    cardElements().forEach(element => expect(element.classList).toContain('highlight-disabled'));
  });

  it('renders one summary box per stack attribute above the top card', () => {
    host.stackData = makeStack([makeCard({ uuid: 'first', index: 0 })], {
      attributes: [
        { icon: 'hp', value: 7 },
        { icon: 'speed', value: 3, warning: true }
      ]
    });
    fixture.detectChanges();

    const boxes = fixture.nativeElement.querySelectorAll('.summary-box');
    expect(boxes.length).toBe(2);
    const values = Array.from(boxes as NodeListOf<Element>).map(
      box => box.querySelector('.summary-value')?.textContent
    );
    expect(values).toContain('7');
    const images = Array.from(boxes as NodeListOf<Element>).map(
      box => box.querySelector<HTMLImageElement>('.summary-box-image')?.src
    );
    expect(images?.[0]).toContain('card_stack_info_box_blue.png');
    expect(images?.[1]).toContain('card_stack_info_box_red.png');
  });

  it('exposes member card placements for attack indicators', async () => {
    const first = makeCard({ uuid: 'first', index: 0 });
    host.stackData = makeStack([first]);
    fixture.detectChanges();
    await finishAnimations(...cardElements());

    const placement = host.stack?.getCardPlacement('first');
    expect(placement?.position.x).toBeCloseTo(36.875, 2);
    expect(placement?.depth).toBe(8); // player colony stack depth modifier
  });

  it('resolves flight targets through the card resolver', () => {
    const resolver: StackCardResolver = {
      flightTarget: (): CardFlightTarget => ({ placement: DISCARD_PLACEMENT })
    };
    host.resolver = resolver;
    const first = makeCard({ uuid: 'first', index: 0 });
    host.stackData = makeStack([first]);
    fixture.detectChanges();
    cardElements().forEach(element => animationsOf(element).forEach(a => a.finish()));
    fixture.detectChanges();

    host.stackData = makeStack([]);
    fixture.detectChanges();

    expect(cardTransformPosition(finalKeyframe(cardElements()[0])).x).toBeCloseTo(91.25, 3);
  });
});
