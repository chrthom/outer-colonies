import { Component, ViewChild } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { GameInteractionService } from '../services/game_interaction_service';
import { SchedulerService } from '../services/scheduler_service';
import { SocketService } from '../socket_service';
import { cardTransformPosition } from '../testing/card_transforms';
import { makeManualScheduler, makeSocketStub } from '../testing/game_service_stubs';
import { CardPlacement } from './board_layout';
import { BoardCardComponent } from './board_card.component';

/** Host wrapper binding the inputs under test. */
@Component({
  imports: [BoardCardComponent],
  template: `
    <app-board-card
      #card
      [cardId]="cardId"
      [cropped]="cropped"
      [pileSize]="pileSize"
      [highlight]="highlight"
      [interactive]="interactive"
      [enableZoom]="enableZoom"
      [initialPlacement]="placement"
      (cardClick)="clicked = true"
    />
  `
})
class TestHostComponent {
  cardId = 42;
  cropped = false;
  pileSize = 0;
  highlight: 'none' | 'disabled' | 'selectable' | 'selected' = 'none';
  interactive = true;
  enableZoom = true;
  placement: CardPlacement = {
    position: { x: 10, y: 20 },
    scale: 1,
    tilt: 30,
    angle: 5,
    depth: 12
  };
  clicked = false;

  @ViewChild('card') card?: BoardCardComponent;
}

describe('BoardCardComponent', () => {
  let fixture: ComponentFixture<TestHostComponent>;
  let host: TestHostComponent;
  let card: BoardCardComponent;
  let cardElement: HTMLElement;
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
    spyOn(interaction, 'toggleZoomCard');
    spyOn(interaction, 'updateZoomCardPosition');
    spyOn(interaction, 'hideZoomCard');

    fixture = TestBed.createComponent(TestHostComponent);
    document.body.appendChild(fixture.nativeElement);
    host = fixture.componentInstance;
    fixture.detectChanges();
    card = host.card!;
    cardElement = card.getCardElement();
  });

  afterEach(() => {
    document.body.removeChild(fixture.nativeElement);
  });

  /**
   * Finishes the element's running animations and awaits their
   * finished promises, so committed placement state is observable afterwards.
   */
  async function finishAnimations(element: HTMLElement): Promise<void> {
    const animations = element.getAnimations().filter(animation => animation.playState != 'finished');
    const finished = Promise.all(animations.map(animation => animation.finished.catch(() => undefined)));
    animations.forEach(animation => animation.finish());
    await finished;
  }

  it('applies the initial placement as a CSS transform with depth', () => {
    const position = cardTransformPosition(cardElement.style.transform);
    expect(position.x).toBeCloseTo(10, 4);
    expect(position.y).toBeCloseTo(20, 4);
    expect(cardElement.style.transform).toContain('rotateX(30deg)');
    expect(cardElement.style.zIndex).toBe('12');
    expect(cardElement.classList).toContain('placed');
  });

  it('renders the pile depth image only for non-empty piles', () => {
    expect(cardElement.querySelector('.card-pile')).toBeNull();

    host.pileSize = 3;
    fixture.detectChanges();

    const pile = cardElement.querySelector<HTMLImageElement>('.card-pile');
    expect(pile?.src).toContain('card_pile_3.png');
  });

  it('reflects the highlight states as CSS classes', () => {
    expect(cardElement.classList).not.toContain('highlight-selectable');

    host.highlight = 'selectable';
    fixture.detectChanges();
    expect(cardElement.classList).toContain('highlight-selectable');

    host.highlight = 'selected';
    fixture.detectChanges();
    expect(cardElement.classList).toContain('highlight-selected');
    expect(cardElement.classList).not.toContain('highlight-selectable');

    host.highlight = 'disabled';
    fixture.detectChanges();
    expect(cardElement.classList).toContain('highlight-disabled');
  });

  it('applies animation targets immediately for zero duration', () => {
    card.animateTo(
      { position: { x: 55, y: 60 }, scale: 1.14, tilt: 5, angle: 180, depth: 15 },
      { duration: 0 }
    );

    const position = cardTransformPosition(cardElement.style.transform);
    expect(position.x).toBeCloseTo(55, 4);
    expect(position.y).toBeCloseTo(60, 4);
    expect(cardElement.style.transform).toContain('scale(1.14)');
    expect(cardElement.style.zIndex).toBe('15');
  });

  it('animates via the Web Animations API and commits the target on finish', async () => {
    const target: CardPlacement = { position: { x: 80, y: 10 }, scale: 1, tilt: 5, angle: 0, depth: 50 };
    card.animateTo(target, { duration: 550 });

    const animations = cardElement.getAnimations();
    expect(animations.length).toBe(1);

    await finishAnimations(cardElement);
    const position = cardTransformPosition(cardElement.style.transform);
    expect(position.x).toBeCloseTo(80, 4);
    expect(position.y).toBeCloseTo(10, 4);
    expect(card.getPlacement().position.x).toBe(80);
  });

  it('renders the card centered on the target point regardless of angle and scale', () => {
    // Without the board ancestor the card size vars are undefined, so set a
    // real size to make a misplaced centering translate observable.
    fixture.nativeElement.style.setProperty('--oc-card-width', '100px');
    fixture.nativeElement.style.setProperty('--oc-card-height', '200px');
    const target = { x: 50, y: 25 };
    card.applyPlacement({ position: target, scale: 2.4, tilt: 0, angle: 180, depth: 1 });

    // A zero-size probe at the bare target position resolves the same cqw/cqh
    // units, giving the expected center in pixels independent of viewport size.
    const probe = document.createElement('div');
    probe.style.position = 'absolute';
    probe.style.left = '0';
    probe.style.top = '0';
    probe.style.transform = `translate3d(${target.x}cqw, ${target.y}cqh, 0)`;
    fixture.nativeElement.appendChild(probe);

    const cardRect = cardElement.getBoundingClientRect();
    const probeRect = probe.getBoundingClientRect();
    probe.remove();

    expect((cardRect.left + cardRect.right) / 2).toBeCloseTo((probeRect.left + probeRect.right) / 2, 0);
    expect((cardRect.top + cardRect.bottom) / 2).toBeCloseTo((probeRect.top + probeRect.bottom) / 2, 0);
  });

  it('recovers the interpolated placement when a flight is superseded mid-air', async () => {
    const first: CardPlacement = { position: { x: 80, y: 10 }, scale: 1, tilt: 5, angle: 0, depth: 50 };
    const second: CardPlacement = { position: { x: 20, y: 70 }, scale: 1.14, tilt: 10, angle: 90, depth: 60 };
    let firstCompleted = false;
    let secondCompleted = false;

    card.animateTo(first, { duration: 1000, easing: 'linear', onComplete: () => (firstCompleted = true) });

    const flight = cardElement.getAnimations()[0];
    flight.pause();
    flight.currentTime = 500;

    // Halfway through the linear flight the placement is interpolated between
    // the initial placement (10, 20, tilt 30, angle 5) and the first target.
    const mid = card.getPlacement();
    expect(mid.position.x).toBeGreaterThan(10);
    expect(mid.position.x).toBeLessThan(80);
    expect(mid.position.y).toBeGreaterThan(10);
    expect(mid.position.y).toBeLessThan(20);
    expect(mid.scale).toBeCloseTo(1, 3);
    expect(mid.tilt).toBeCloseTo(17.5, 1);
    expect(mid.angle).toBeCloseTo(2.5, 1);

    card.animateTo(second, { duration: 550, onComplete: () => (secondCompleted = true) });

    // The superseding flight starts from the recovered mid-flight placement:
    // at its start the recovered placement matches the mid-flight one.
    const superseding = cardElement.getAnimations()[0];
    superseding.pause();
    superseding.currentTime = 0;
    const restarted = card.getPlacement();
    expect(Math.abs(restarted.position.x - mid.position.x)).toBeLessThan(1);
    expect(Math.abs(restarted.position.y - mid.position.y)).toBeLessThan(1);
    expect(restarted.scale).toBeCloseTo(mid.scale, 3);
    expect(restarted.tilt).toBeCloseTo(mid.tilt, 3);
    expect(restarted.angle).toBeCloseTo(mid.angle, 3);

    await finishAnimations(cardElement);

    expect(firstCompleted).toBeFalse();
    expect(secondCompleted).toBeTrue();
    expect(card.getPlacement().position.x).toBe(20);
    expect(card.getPlacement().position.y).toBe(70);
  });

  it('recovers upside-down mid-flight angles without an extra full spin', () => {
    // An opponent card flies between angles beyond the decomposition range:
    // the matrix folds rotations into (-180°, 180°], so the recovered angle
    // must be shifted back next to the committed 180° orientation.
    const start: CardPlacement = { position: { x: 40, y: 40 }, scale: 1, tilt: 30, angle: 175, depth: 0 };
    const target: CardPlacement = { position: { x: 60, y: 40 }, scale: 1, tilt: 30, angle: 185, depth: 0 };
    card.applyPlacement(start);
    card.animateTo(target, { duration: 1000, easing: 'linear' });

    const flight = cardElement.getAnimations()[0];
    flight.pause();
    flight.currentTime = 500;

    const mid = card.getPlacement();
    expect(mid.angle).toBeGreaterThan(170);
    expect(mid.angle).toBeLessThan(200);
  });

  it('emits cardClick on left pointerdown', () => {
    const face = cardElement.querySelector<HTMLElement>('.card-face')!;
    face.dispatchEvent(new PointerEvent('pointerdown', { button: 0 }));

    expect(host.clicked).toBeTrue();
  });

  it('toggles the zoom preview on contextmenu and tracks the pointer', () => {
    const face = cardElement.querySelector<HTMLElement>('.card-face')!;
    face.dispatchEvent(
      new MouseEvent('contextmenu', { clientX: 120, clientY: 80, bubbles: true, cancelable: true })
    );
    face.dispatchEvent(new PointerEvent('pointermove', { clientX: 130, clientY: 90 }));

    expect(interaction.toggleZoomCard).toHaveBeenCalledWith(42, jasmine.any(Number), jasmine.any(Number));
    expect(interaction.updateZoomCardPosition).toHaveBeenCalled();
  });

  it('hides the zoom preview when the pointer leaves the card', () => {
    const face = cardElement.querySelector<HTMLElement>('.card-face')!;
    face.dispatchEvent(new PointerEvent('pointerleave'));

    expect(interaction.hideZoomCard).toHaveBeenCalled();
  });

  it('ignores interactions when inactive', () => {
    host.interactive = false;
    fixture.detectChanges();

    const face = cardElement.querySelector<HTMLElement>('.card-face')!;
    face.dispatchEvent(new PointerEvent('pointerdown', { button: 0 }));
    face.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));

    expect(host.clicked).toBeFalse();
    expect(interaction.toggleZoomCard).not.toHaveBeenCalled();
  });
});
