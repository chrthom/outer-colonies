import { Zone } from '@shared/config/enums';
import { ClientCardStack, ClientHandCard } from '@shared/interfaces/client_state';

/**
 * Point on the 16:9 board stage in stage-relative units:
 * `x` is a percentage of the stage width, `y` a percentage of the stage height.
 * Both are applied via CSS `translate3d(calc(x * 1cqw), calc(y * 1cqh), …)`
 * inside a size container, so the whole board scales with the viewport and no
 * fixed pixel stage size is baked into component logic.
 */
export interface StagePoint {
  x: number;
  y: number;
}

/** Full placement state of a board card: stage position, scale, tilts, and z depth. */
export interface CardPlacement {
  position: StagePoint;
  scale: number;
  tilt: number;
  angle: number;
  depth: number;
}

/**
 * Board card tilt in degrees for the CSS `rotateX()` transform. The signs are
 * CSS conventions (positive rotateX tips the top edge away from the viewer),
 * matching the former board renderer's model rotations, which used
 * the opposite sign in model space.
 */
export const CARD_TILT = {
  /** Nearly upright, facing the viewer (hand cards, expanded stack cards). */
  neutral: 5,
  /** Board cards lying tilted on the zone plane. */
  board: 30
} as const;

/**
 * The former renderer's perspective camera, which shrank and repositioned
 * every card on the stage. The former board rendered cards as Phaser 3D
 * planes inside a perspective camera with a 45° field of view whose axis
 * pierces the stage at the perspective origin; a card on the `z = 0` model
 * plane rendered at exactly its texture size of 411×561 px.
 */

/** Camera axis origin on the stage, in percent (885/2400, 675/1350). */
export const CAMERA_ORIGIN: StagePoint = { x: (885 / 2400) * 100, y: (675 / 1350) * 100 };

const CAMERA = {
  origin: CAMERA_ORIGIN,
  /**
   * Camera distance to the z=0 model plane, derived like the former
   * `Plane.setViewHeight`: `(stage height / texture height) / tan(fov/2)`.
   */
  viewDistance: 1350 / 561 / Math.tan(Math.PI / 8),
  /**
   * Projected stage percent per stage percent of layout distance from the
   * origin, from the former perspective factors 0.0054 / -0.00395 applied
   * per texture pixel (411×561): `411 * 0.0054` and `561 * 0.00395`.
   */
  factor: { x: 411 * 0.0054, y: 561 * 0.00395 }
} as const;

/**
 * Model z distances of the former perspective camera at which the renderer
 * placed cards (`perspectiveConfig.distance`).
 */
export const CARD_DISTANCE = {
  /** Cards lying on the board plane (stacks, hand, deck, and discard piles). */
  board: -7.5,
  /** Cards lifted out of a stack for hover inspection. */
  expanded: -6.6,
  /** The maximized tactic card preview in front of the origin plane. */
  near: 2.2
} as const;

/** Z depth (z-index) tiers, kept from the former board renderer's depth config. */
export const CARD_DEPTH = {
  cardStack: 0,
  cardStackExpanded: 15,
  indicator: 30,
  discardCard: 40,
  handCard: 50,
  battleEffect: 70,
  maxedTacticCard: 80
} as const;

/**
 * Full card face size relative to the stage (card texture 411×561 on the
 * 2400×1350 reference stage). Must stay in sync with the `--oc-card-*` custom
 * properties of the board styles.
 */
export const CARD_SIZE = {
  width: (411 / 2400) * 100,
  height: (561 / 1350) * 100
} as const;

/**
 * Projected scale of a card at the given model z distance: the former camera
 * shrank cards to `viewDistance / (viewDistance - z)` of their texture size
 * (board cards to ~0.44x, the maximized preview grows to ~1.61x).
 */
export function projectedScale(zDistance: number): number {
  return CAMERA.viewDistance / (CAMERA.viewDistance - zDistance);
}

/**
 * Projects a layout stage point through the former perspective camera: the
 * point where a card placed at the given model z distance appears on the
 * stage. Points off the camera axis drift away from it as they recede,
 * exactly like the former 3D plane rendering.
 */
export function projectStagePoint(point: StagePoint, zDistance: number): StagePoint {
  const scale = projectedScale(zDistance);
  return {
    x: CAMERA.origin.x + CAMERA.factor.x * (point.x - CAMERA.origin.x) * scale,
    y: CAMERA.origin.y + CAMERA.factor.y * (point.y - CAMERA.origin.y) * scale
  };
}

/**
 * Builds the rendered placement of a card at a layout position and model z
 * distance: the projected stage position and scale, plus tilt, angle, and
 * depth. All card placements on the board go through here so the CSS board
 * matches the former camera-projected rendering.
 */
export function cardPlacement(
  position: StagePoint,
  zDistance: number,
  tilt: number,
  angle: number,
  depth: number
): CardPlacement {
  return {
    position: projectStagePoint(position, zDistance),
    scale: projectedScale(zDistance),
    tilt,
    angle,
    depth
  };
}

/** Zone rectangle geometry relative to the stage. */
export const ZONES = {
  width: (1750 / 2400) * 100,
  height: (240 / 1350) * 100,
  /** Corner insets shrinking each zone ring towards the top edge. */
  offset: {
    xTop: (18 / 2400) * 100,
    xBottom: (4 / 2400) * 100
  }
} as const;

/** Identifiers, caption, anchor, and corner color of the five board zones. */
export interface ZoneMarker {
  id: 'playerColony' | 'playerOrbit' | 'neutral' | 'opponentColony' | 'opponentOrbit';
  center: StagePoint;
  caption: string;
  color: 'player' | 'neutral' | 'opponent';
}

/**
 * The five board zones with their captions and text colors. The array order
 * defines the per-zone corner index of `zoneCornerPlacements`, mirroring the
 * former renderer's inset and depth tiers which grow with the zone's distance
 * from the player (opponent orbit = 4, opponent colony = 5).
 */
export const ZONE_MARKERS: ZoneMarker[] = [
  {
    id: 'playerColony',
    center: { x: 36.875, y: (1217 / 1350) * 100 },
    caption: 'Koloniezone',
    color: 'player'
  },
  {
    id: 'playerOrbit',
    center: { x: 36.875, y: (946 / 1350) * 100 },
    caption: 'Orbitale Zone',
    color: 'player'
  },
  {
    id: 'neutral',
    center: { x: 36.875, y: 50 },
    caption: 'Neutrale Zone',
    color: 'neutral'
  },
  {
    id: 'opponentOrbit',
    center: { x: 36.875, y: (404 / 1350) * 100 },
    caption: 'Orbitale Zone',
    color: 'opponent'
  },
  {
    id: 'opponentColony',
    center: { x: 36.875, y: (133 / 1350) * 100 },
    caption: 'Koloniezone',
    color: 'opponent'
  }
];

/**
 * Computes the four zone corner placements (position, in-plane rotation, and
 * depth order) for a zone rectangle with the given center.
 *
 * The corners form a trapezoid whose top edge is inset further than the bottom
 * edge, and inner zones (closer to the stage center) are drawn behind outer
 * zones. The former 3D corner offsets tied exactly where adjacent zones'
 * corners overlap; the (index + 1) * 10 ladder resolves those former junction
 * ties in a fixed direction rather than mirroring a former order.
 *
 * The angles are CSS `rotateZ` turns of the bracket texture (a top-left
 * corner bracket): they wrap each corner of the zone rectangle, turning
 * clockwise from the top-left to the top-right, bottom-right, and bottom-left
 * corner. They are the negated former model rotations, whose positive
 * direction appeared counterclockwise on the stage.
 */
export function zoneCornerPlacements(
  zone: ZoneMarker
): Array<{ position: StagePoint; angle: number; depth: number }> {
  const index = ZONE_MARKERS.findIndex(m => m.id == zone.id) + 1;
  const { xTop, xBottom } = ZONES.offset;
  const halfWidth = ZONES.width / 2;
  const halfHeight = ZONES.height / 2;
  return [
    {
      position: { x: zone.center.x - halfWidth + index * xTop, y: zone.center.y - halfHeight },
      angle: 0,
      depth: (index + 1) * 10
    },
    {
      position: { x: zone.center.x + halfWidth - index * xTop, y: zone.center.y - halfHeight },
      angle: 90,
      depth: (index + 1) * 10
    },
    {
      position: {
        x: zone.center.x - halfWidth + (index - 1) * xTop + xBottom,
        y: zone.center.y + halfHeight
      },
      angle: 270,
      depth: index * 10
    },
    {
      position: {
        x: zone.center.x + halfWidth - (index - 1) * xTop - xBottom,
        y: zone.center.y + halfHeight
      },
      angle: 180,
      depth: index * 10
    }
  ];
}

/** Zone anchor points a stack is placed relative to, per owning player. */
const ZONE_ANCHORS: Record<
  'player' | 'opponent',
  Record<Zone.Colony | Zone.Orbital | Zone.Neutral, StagePoint>
> = {
  player: {
    [Zone.Colony]: { x: (120 / 2400) * 100, y: (1205 / 1350) * 100 },
    [Zone.Orbital]: { x: (120 / 2400) * 100, y: (925 / 1350) * 100 },
    [Zone.Neutral]: { x: (1000 / 2400) * 100, y: (650 / 1350) * 100 }
  },
  opponent: {
    [Zone.Colony]: { x: (120 / 2400) * 100, y: (160 / 1350) * 100 },
    [Zone.Orbital]: { x: (120 / 2400) * 100, y: (430 / 1350) * 100 },
    [Zone.Neutral]: { x: (120 / 2400) * 100, y: (695 / 1350) * 100 }
  }
};

/** Deck, discard pile, and hand origins per owning player. */
export const PILE_POSITIONS = {
  player: {
    deck: { x: (1985 / 2400) * 100, y: (930 / 1350) * 100 },
    discardPile: { x: (2190 / 2400) * 100, y: (930 / 1350) * 100 },
    hand: { x: (2370 / 2400) * 100, y: (1220 / 1350) * 100 }
  },
  opponent: {
    deck: { x: (1875 / 2400) * 100, y: (345 / 1350) * 100 },
    discardPile: { x: (2080 / 2400) * 100, y: (345 / 1350) * 100 },
    hand: { x: (2370 / 2400) * 100, y: (65 / 1350) * 100 }
  }
} as const;

const STACK_LAYOUT = {
  zoneWidth: (1530 / 2400) * 100,
  halfZoneWidth: (680 / 2400) * 100,
  stackYDistance: (31 / 1350) * 100,
  /** Stacks with more cards than this compress their y distance to stay inside the zone. */
  yCompressionBreakpoint: 5,
  randomAngle: 4,
  expanded: {
    xOffset: (90 / 2400) * 100,
    xFactorMoveToCenter: 0.2,
    yFactorMoveToCenter: 0.13
  }
} as const;

const HAND_LAYOUT = {
  xStep: (-50 / 2400) * 100,
  yStep: (5 / 1350) * 100,
  yExpand: (-65 / 1350) * 100,
  startAngle: -10,
  angleStep: 5
} as const;

/** Offset of the value indicator next to deck and discard piles, per owning player. */
export const VALUE_INDICATOR_OFFSETS = {
  player: { x: (-115 / 2400) * 100, y: (-108 / 1350) * 100 },
  opponent: { x: (-80 / 2400) * 100, y: (107 / 1350) * 100 }
} as const;

/** Offset of the retract button from its card. */
export const RETRACT_BUTTON_OFFSET = { x: (66 / 2400) * 100, y: (-87 / 1350) * 100 } as const;

/** Card stack attribute summary box geometry. */
export const SUMMARY_BOX_LAYOUT = {
  boxesPerRow: 4,
  xStep: (44 / 2400) * 100,
  yStep: (49 / 1350) * 100,
  iconOffset: { x: (3 / 2400) * 100, y: (10 / 1350) * 100 },
  /** Info box texture is 70×63 px on the reference stage. */
  boxSize: { width: (70 / 2400) * 100, height: (63 / 1350) * 100 },
  /** Attribute icon texture is 20×20 px on the reference stage. */
  iconSize: { width: (20 / 2400) * 100, height: (20 / 1350) * 100 }
} as const;

/** Maximized tactic card preview target (stage center). */
export const MAXIMIZED_TACTIC_CARD_TARGET: StagePoint = { x: 50, y: (650 / 1350) * 100 };

/** Default easing curves for card movement, matching the former board renderer's tween eases. */
export const CARD_EASING = {
  /** Position tweens used `Cubic.easeInOut`. */
  position: 'cubic-bezier(0.645, 0.045, 0.355, 1)',
  /** Rotation tweens used `Quad.easeInOut`. */
  rotation: 'cubic-bezier(0.455, 0.03, 0.515, 0.955)',
  /** Indicator pop-in used a quick `Quad`-like fade. */
  indicator: 'ease-out'
} as const;

/**
 * Returns the zone anchor a stack is placed relative to.
 */
export function zoneAnchor(stack: ClientCardStack): StagePoint {
  const anchors = stack.ownedByPlayer ? ZONE_ANCHORS.player : ZONE_ANCHORS.opponent;
  if (stack.zone == Zone.Colony) return anchors[Zone.Colony];
  if (stack.zone == Zone.Orbital) return anchors[Zone.Orbital];
  return anchors[Zone.Neutral];
}

/**
 * Returns the highest card index inside the stack (0 for single-card stacks).
 */
export function stackMaxIndex(stack: ClientCardStack): number {
  return Math.max(...stack.cards.map(c => c.index));
}

/**
 * Computes the collapsed x position of a card stack inside its zone, spreading
 * stacks evenly across the (shrunken) zone width.
 */
export function stackTargetX(stack: ClientCardStack): number {
  let zoneWidth = stack.zone == Zone.Neutral ? STACK_LAYOUT.halfZoneWidth : STACK_LAYOUT.zoneWidth;
  let shrinkZone = ZONES.offset.xTop + ZONES.offset.xBottom;
  if (stack.zone == Zone.Colony && stack.ownedByPlayer) shrinkZone *= 0;
  else if (stack.zone == Zone.Neutral) shrinkZone *= 2;
  else if (stack.zone == Zone.Orbital && !stack.ownedByPlayer) shrinkZone *= 3;
  else if (stack.zone == Zone.Colony) shrinkZone *= 4;
  zoneWidth -= shrinkZone * 2;
  let x = zoneWidth;
  if (stack.zoneCardsNum <= 2) x /= 2;
  if (stack.zoneCardsNum == 2) x += zoneWidth / 4 - (stack.index * zoneWidth) / 2;
  else if (stack.zoneCardsNum > 2) x -= (stack.index * zoneWidth) / (stack.zoneCardsNum - 1);
  x += shrinkZone;
  return zoneAnchor(stack).x + x;
}

/**
 * Computes the y offset (from the zone anchor) of the card with the given index
 * inside a stack, optionally expanded for hover inspection. Stacks with more
 * cards than the compression breakpoint squeeze their y distance.
 */
export function stackCardYOffset(
  index: number,
  maxIndex: number,
  ownedByPlayer: boolean,
  expand?: boolean
): number {
  const orientation = ownedByPlayer ? 1 : -1;
  const breakpoint = STACK_LAYOUT.yCompressionBreakpoint;
  const yStep = STACK_LAYOUT.stackYDistance * (expand ? 2 : 1);
  const yDistance = orientation * (maxIndex < breakpoint ? yStep : (yStep * (breakpoint - 1)) / maxIndex);
  const modIndex = expand && index > maxIndex / 2 ? index - Math.round(maxIndex / 2) : index;
  return modIndex * yDistance;
}

/**
 * Computes the absolute stage position of a card inside a stack.
 */
export function stackCardPosition(stack: ClientCardStack, index: number): StagePoint {
  const anchor = zoneAnchor(stack);
  return {
    x: stackTargetX(stack),
    y: anchor.y + stackCardYOffset(index, stackMaxIndex(stack), stack.ownedByPlayer)
  };
}

/**
 * Computes the absolute stage position of an expanded stack card: cards move
 * apart horizontally, and the whole stack drifts towards a readable cluster
 * around the stage center, mirroring the former expansion factors.
 */
export function stackCardExpandedPosition(stack: ClientCardStack, index: number): StagePoint {
  const anchor = zoneAnchor(stack);
  const maxIndex = stackMaxIndex(stack);
  const collapsedX = stackTargetX(stack);
  const offset = STACK_LAYOUT.expanded.xOffset * (index > maxIndex / 2 ? -1 : 1);
  const moveToCenterX = (STACK_LAYOUT.zoneWidth / 2 - collapsedX) * STACK_LAYOUT.expanded.xFactorMoveToCenter;
  const moveToCenterY = (50 - anchor.y) * STACK_LAYOUT.expanded.yFactorMoveToCenter;
  return {
    x: collapsedX + (maxIndex == 0 ? 0 : offset) + moveToCenterX,
    y: anchor.y + stackCardYOffset(index, maxIndex, stack.ownedByPlayer, true) + moveToCenterY
  };
}

/**
 * Deterministic pseudo-random stack angle in `[-randomAngle, +randomAngle)`,
 * derived from a position-dependent reference value.
 */
export function stackRandomAngle(referenceValue: number): number {
  const randomAngle = STACK_LAYOUT.randomAngle;
  return (referenceValue % (randomAngle * 2)) - randomAngle;
}

/**
 * Computes the in-plane angle of a stack card: 180° for opponent cards plus a
 * deterministic random angle (collapsed) or a fixed ±random angle spread
 * towards the upper half of the stack (expanded).
 */
export function stackCardAngle(
  stack: ClientCardStack,
  index: number,
  position: StagePoint,
  expand?: boolean
): number {
  const maxIndex = stackMaxIndex(stack);
  const randomAngle = expand
    ? STACK_LAYOUT.randomAngle * (index > maxIndex / 2 ? -1 : 1)
    : stackRandomAngle(position.x + position.y);
  return (stack.ownedByPlayer ? 0 : 180) + randomAngle;
}

/** Stack depth modifier per zone, kept from the former board renderer's depth logic. */
export function stackDepth(stack: ClientCardStack): number {
  let depth = CARD_DEPTH.cardStack;
  if (stack.ownedByPlayer && stack.zone == Zone.Colony) depth += 8;
  else if (stack.ownedByPlayer && stack.zone == Zone.Orbital) depth += 6;
  else if (stack.zone == Zone.Neutral) depth += 4;
  else if (stack.zone == Zone.Orbital) depth += 2;
  return depth;
}

/**
 * Computes the target stage position of a hand card slot. The hand fans out
 * from the right stage edge; `index` counts from the leftmost card.
 */
export function handCardPosition(handCard: ClientHandCard, handSize: number): StagePoint {
  const piles = handCard.ownedByPlayer ? PILE_POSITIONS.player : PILE_POSITIONS.opponent;
  const inverseIndex = handSize - handCard.index - 1;
  return {
    x: piles.hand.x + inverseIndex * HAND_LAYOUT.xStep,
    y: piles.hand.y + (handCard.ownedByPlayer ? 1 : -1) * inverseIndex * HAND_LAYOUT.yStep
  };
}

/**
 * Computes the fan angle of a hand card slot. The CSS rotation is the negated
 * former model rotation, because a positive model rotation appeared
 * counterclockwise on the former stage while a positive CSS `rotateZ` turns
 * clockwise: the fan tips the outer edges of each card outwards, as before.
 */
export function handCardAngle(handCard: ClientHandCard, handSize: number): number {
  const inverseIndex = handSize - handCard.index - 1;
  const factor = handCard.ownedByPlayer ? 1 : -1;
  const orientation = handCard.ownedByPlayer ? 0 : 180;
  const angle = -(orientation + factor * (HAND_LAYOUT.startAngle + inverseIndex * HAND_LAYOUT.angleStep));
  // Rotations interpolate numerically, so each fan's angles must stay in one
  // contiguous range around its orientation: the player fan around 0, the
  // opponent fan (upside-down cards) around 180.
  return handCard.ownedByPlayer ? angle : angle + 360;
}

/**
 * Computes the spread position of a hand card while a sibling card is hovered:
 * the hovered card lifts up, and its siblings shift apart symmetrically.
 *
 * @param hoveredIndex Index of the hovered hand card.
 */
export function handCardExpandPosition(
  handCard: ClientHandCard,
  handSize: number,
  hoveredIndex: number
): StagePoint {
  const shift = handCard.index > hoveredIndex ? 1 : handCard.index < hoveredIndex ? -1 : -0.5;
  const piles = handCard.ownedByPlayer ? PILE_POSITIONS.player : PILE_POSITIONS.opponent;
  const inverseIndex = handSize - handCard.index - 1;
  const inverseShiftedIndex = handSize - (handCard.index + shift) - 1;
  return {
    x: piles.hand.x + inverseShiftedIndex * HAND_LAYOUT.xStep,
    y:
      piles.hand.y +
      (handCard.ownedByPlayer ? 1 : -1) * inverseIndex * HAND_LAYOUT.yStep +
      (handCard.index == hoveredIndex ? HAND_LAYOUT.yExpand : 0)
  };
}
