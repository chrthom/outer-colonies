import { Component, Input } from '@angular/core';
import { StagePoint } from './board_layout';

/**
 * Ellipse-shaped counter next to the deck and discard piles, tinted by
 * ownership and flashing the critical color when the deck runs low.
 */
@Component({
  selector: 'app-value-indicator',
  template: `
    <span
      class="value-indicator"
      [class.critical]="critical"
      [style.transform]="'translate3d(' + position.x + 'cqw, ' + position.y + 'cqh, 0)'"
      aria-hidden="true"
    >
      <span class="value-text">{{ value }}</span>
    </span>
  `,
  styles: `
    .value-indicator {
      position: absolute;
      left: 0;
      top: 0;
      width: var(--oc-value-indicator-w);
      height: var(--oc-value-indicator-h);
      border-radius: 50%;
      background-color: var(--oc-color-player);
      opacity: var(--oc-alpha-normal);
      z-index: 30;
    }
    .value-indicator.critical {
      background-color: var(--oc-color-opponent);
    }
    .value-text {
      position: absolute;
      inset: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      color: var(--oc-color-hover);
      font-family: var(--oc-font-caption);
      font-size: var(--oc-font-size-small);
    }
  `
})
export class ValueIndicatorComponent {
  @Input() value!: number;
  @Input() critical = false;
  @Input() position!: StagePoint;
}
