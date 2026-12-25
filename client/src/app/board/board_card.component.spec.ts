import { Component, ViewChild } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { GameInteractionService } from '../services/game_interaction_service';
import { SchedulerService } from '../services/scheduler_service';
import { SocketService } from '../socket_service';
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
    expect(cardElement.style.transform).toContain('translate3d(10cqw, 20cqh, 0px)');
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

    expect(cardElement.style.transform).toContain('translate3d(55cqw, 60cqh, 0px)');
    expect(cardElement.style.transform).toContain('scale(1.14)');
    expect(cardElement.style.zIndex).toBe('15');
  });

  it('animates via the Web Animations API and commits the target on finish', async () => {
    const target: CardPlacement = { position: { x: 80, y: 10 }, scale: 1, tilt: 5, angle: 0, depth: 50 };
    card.animateTo(target, { duration: 550 });

    const animations = cardElement.getAnimations();
    expect(animations.length).toBe(1);

    await finishAnimations(cardElement);
    expect(cardElement.style.transform).toContain('translate3d(80cqw, 10cqh, 0px)');
    expect(card.getPlacement().position.x).toBe(80);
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
