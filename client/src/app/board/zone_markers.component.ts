import { Component, Input } from '@angular/core';
import { zoneCornerPlacements, ZoneMarker, ZONE_MARKERS } from './board_layout';

/**
 * The five board zones: four corner markers each plus a caption, rendered as
 * DOM/CSS 3D elements with the same board tilt as the cards. Corner markers
 * are masked, color-tinted per ownership, and ordered so inner zones render
 * behind outer ones.
 */
@Component({
  selector: 'app-zone-markers',
  template: `
    @for (zone of zones; track zone.id) {
      @for (corner of cornerPlacements(zone); track $index) {
        <span
          class="zone-corner"
          [class.player]="zone.color === 'player'"
          [class.opponent]="zone.color === 'opponent'"
          [style.--corner-x]="corner.position.x"
          [style.--corner-y]="corner.position.y"
          [style.--corner-angle]="corner.angle"
          [style.zIndex]="corner.depth"
        ></span>
      }
      <span
        class="zone-caption"
        [class.player]="zone.color === 'player'"
        [class.opponent]="zone.color === 'opponent'"
        [style.--caption-x]="zone.center.x"
        [style.--caption-y]="zone.center.y"
        >{{ zone.caption }}</span
      >
    }
  `,
  styles: `
    :host {
      display: block;
      pointer-events: none;
    }
    .zone-corner {
      position: absolute;
      left: 0;
      top: 0;
      width: var(--oc-corner-size);
      height: var(--oc-corner-size);
      // Like the board cards, the perspective divide anchors at the former
      // camera axis (885, 675 on the reference stage, minus the corner
      // element's half size) so the tilted brackets foreshorten towards it.
      // The standalone perspective property only affects children and would
      // leave the corner's own rotateX without foreshortening. The centering
      // translate sits before the rotations so they turn the corner around
      // the target point instead of rotating the centering offset itself, and
      // rotateZ applies after (inside of) rotateX, matching the former model
      // rotation order.
      transform: translate3d(var(--oc-corner-anchor-x), var(--oc-corner-anchor-y), 0) perspective(100cqw)
        translate3d(
          calc((var(--corner-x) * 1cqw) - var(--oc-corner-anchor-x)),
          calc((var(--corner-y) * 1cqh) - var(--oc-corner-anchor-y)),
          0
        )
        translate(-50%, -50%) rotateZ(calc(var(--corner-angle) * 1deg)) rotateX(var(--oc-zone-tilt));
      background-color: var(--oc-color-neutral);
      mask-image: var(--oc-zone-corner-icon);
      mask-size: 100% 100%;
      opacity: var(--oc-alpha-faded);
    }
    .zone-corner.player {
      background-color: var(--oc-color-player);
    }
    .zone-corner.opponent {
      background-color: var(--oc-color-opponent);
    }
    .zone-caption {
      position: absolute;
      left: 0;
      top: 0;
      transform: translate3d(calc(var(--caption-x) * 1cqw), calc(var(--caption-y) * 1cqh), 0)
        translate(-50%, -50%);
      color: var(--oc-color-neutral);
      font-family: var(--oc-font-caption);
      font-size: var(--oc-font-size-giant);
      opacity: var(--oc-alpha-transparent);
      text-align: center;
      white-space: pre-line;
    }
    .zone-caption.player {
      color: var(--oc-color-player);
    }
    .zone-caption.opponent {
      color: var(--oc-color-opponent);
    }
  `
})
export class ZoneMarkersComponent {
  @Input() zones: ZoneMarker[] = ZONE_MARKERS;

  /** Corner placements (position, rotation, depth) of one zone's four corners. */
  protected cornerPlacements(zone: ZoneMarker) {
    return zoneCornerPlacements(zone);
  }
}
