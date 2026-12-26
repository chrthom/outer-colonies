import { Component, EventEmitter, Input, Output, inject } from '@angular/core';
import { AssetPreloaderService } from '../services/asset_preloader_service';
import { GameInteractionService } from '../services/game_interaction_service';
import { StagePoint } from './board_layout';

/**
 * Retract button shown on hoverable stack cards with the `retractable`
 * flag. Critical buttons (cards with insufficient energy) stay visible even
 * when the stack is collapsed, mirroring the former board renderer's button behavior.
 *
 * Position changes animate via a CSS `transform` transition so the button
 * follows its card's flight, and show/hide fades match the former indicator
 * tween duration. The corner-lit tint approximates the former renderer's
 * per-corner tint with a top-right highlight.
 */
@Component({
  selector: 'app-retract-card-button',
  template: `
    <button
      type="button"
      class="retract-button"
      [class.shown]="shown"
      [class.critical]="critical"
      [class.hovered]="hovered"
      [style.transform]="transform"
      [style.--oc-retract-icon]="'url(' + iconUrl + ')'"
      aria-label="Karte zurücknehmen"
      title="Karte zurücknehmen"
      (click)="onClick()"
      (pointerenter)="hovered = true; pointerEnter.emit()"
      (pointerleave)="hovered = false; pointerLeave.emit()"
    ></button>
  `,
  styles: `
    .retract-button {
      position: absolute;
      left: 0;
      top: 0;
      width: var(--oc-retract-size-w);
      height: var(--oc-retract-size-h);
      padding: 0;
      border: none;
      background-color: var(--oc-color-player);
      background-image: linear-gradient(225deg, #ffffff 0%, #ffffff 25%, transparent 60%);
      mask-image: var(--oc-retract-icon);
      mask-size: 100% 100%;
      opacity: 0;
      z-index: 30;
      cursor: pointer;
      transition:
        transform 550ms cubic-bezier(0.645, 0.045, 0.355, 1),
        opacity 200ms ease-out;
    }
    .retract-button.shown {
      opacity: var(--oc-alpha-normal);
    }
    .retract-button.critical {
      background-color: var(--oc-color-opponent);
    }
    .retract-button.hovered {
      background-color: var(--oc-color-neutral);
      background-image: none;
    }
    .retract-button:focus-visible {
      outline: 2px solid var(--oc-color-hover);
      outline-offset: 3px;
    }
  `
})
export class RetractCardButtonComponent {
  @Input() stackUUID!: string;
  @Input() cardUUID!: string;
  /** Target position in stage percent (card position plus button offset). */
  @Input() position!: StagePoint;
  /** Whether the button is visible (stack expanded or button critical). */
  @Input() shown = false;
  /** Whether the card has insufficient energy and the button must stay visible. */
  @Input() critical = false;

  @Output() readonly pointerEnter = new EventEmitter<void>();
  @Output() readonly pointerLeave = new EventEmitter<void>();

  protected hovered = false;

  private readonly interaction = inject(GameInteractionService);
  private readonly assetPreloader = inject(AssetPreloaderService);

  /** CSS transform placing the button at its stage position. */
  protected get transform(): string {
    return `translate3d(${this.position.x}cqw, ${this.position.y}cqh, 0)`;
  }

  /** Asset URL of the retract button icon. */
  protected get iconUrl(): string {
    return this.assetPreloader.getIconUrl('retract_card');
  }

  /** Reports the retract intent for the button's card. */
  protected onClick(): void {
    this.interaction.retractCard(this.stackUUID, this.cardUUID);
  }
}
