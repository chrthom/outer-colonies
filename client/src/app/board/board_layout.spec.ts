import { Zone } from '@shared/config/enums';
import { ClientCard, ClientCardStack, ClientHandCard } from '@shared/interfaces/client_state';
import {
  CARD_DISTANCE,
  CARD_TILT,
  cardPlacement,
  handCardAngle,
  handCardExpandPosition,
  handCardPosition,
  PILE_POSITIONS,
  projectStagePoint,
  projectedScale,
  stackCardAngle,
  stackCardExpandedPosition,
  stackCardPosition,
  stackDepth,
  stackMaxIndex,
  stackRandomAngle,
  stackTargetX,
  VALUE_INDICATOR_OFFSETS,
  zoneAnchor,
  zoneCornerPlacements,
  ZONE_MARKERS
} from './board_layout';

function makeCard(over: Partial<ClientCard> = {}): ClientCard {
  return {
    uuid: 'card-uuid',
    id: 1,
    index: 0,
    battleReady: true,
    retractable: false,
    insufficientEnergy: false,
    ...over
  };
}

function makeStack(over: Partial<ClientCardStack> = {}): ClientCardStack {
  return {
    uuid: 'stack-uuid',
    zone: Zone.Colony,
    cards: [makeCard()],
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
    uuid: 'hand-uuid',
    cardId: 42,
    index: 0,
    playable: true,
    validTargets: [],
    ownedByPlayer: true,
    optionsToSelect: 0,
    ...over
  };
}

describe('board_layout', () => {
  describe('zoneAnchor', () => {
    it('anchors player stacks in the player zones', () => {
      const colony = zoneAnchor(makeStack({ zone: Zone.Colony, ownedByPlayer: true }));
      const orbit = zoneAnchor(makeStack({ zone: Zone.Orbital, ownedByPlayer: true }));

      expect(colony.y).toBeGreaterThan(orbit.y);
      expect(orbit.y).toBeGreaterThan(50);
    });

    it('mirrors opponent zones above the stage center', () => {
      const colony = zoneAnchor(makeStack({ zone: Zone.Colony, ownedByPlayer: false }));

      expect(colony.y).toBeLessThan(50);
    });

    it('uses the shared neutral anchor for the player and separate one for the opponent', () => {
      const player = zoneAnchor(makeStack({ zone: Zone.Neutral, ownedByPlayer: true }));
      const opponent = zoneAnchor(makeStack({ zone: Zone.Neutral, ownedByPlayer: false }));

      expect(player.x).toBeCloseTo(41.667, 2);
      expect(opponent.x).toBeCloseTo(5, 2);
    });
  });

  describe('stackTargetX', () => {
    it('centers a single stack in its zone', () => {
      const anchor = zoneAnchor(makeStack());
      const x = stackTargetX(makeStack());

      expect(x).toBeCloseTo(anchor.x + ((1530 / 2400) * 100) / 2, 1);
    });

    it('spreads multiple stacks evenly across the zone', () => {
      const anchor = zoneAnchor(makeStack());
      const zoneWidth = (1530 / 2400) * 100;
      const first = stackTargetX(makeStack({ index: 0, zoneCardsNum: 3 }));
      const middle = stackTargetX(makeStack({ index: 1, zoneCardsNum: 3 }));
      const last = stackTargetX(makeStack({ index: 2, zoneCardsNum: 3 }));

      expect(first).toBeCloseTo(anchor.x + zoneWidth, 1);
      expect(middle).toBeCloseTo(anchor.x + zoneWidth / 2, 1);
      expect(last).toBeCloseTo(anchor.x, 1);
    });

    it('uses the shrunken half zone width in the neutral zone', () => {
      const anchorX = zoneAnchor(makeStack({ zone: Zone.Neutral })).x;
      const x = stackTargetX(makeStack({ zone: Zone.Neutral }));
      const shrinkZone = 2 * ((18 / 2400) * 100 + (4 / 2400) * 100);
      const zoneWidth = (680 / 2400) * 100 - 2 * shrinkZone;
      const expected = zoneWidth / 2 + shrinkZone;

      expect(x).toBeCloseTo(anchorX + expected, 1);
    });
  });

  describe('stackCardPosition', () => {
    it('stacks cards downwards for the player and upwards for the opponent', () => {
      const stack = makeStack({
        cards: [makeCard({ index: 0 }), makeCard({ uuid: 'b', index: 1 })]
      });
      const anchorY = zoneAnchor(stack).y;
      const first = stackCardPosition(stack, 0);
      const second = stackCardPosition(stack, 1);

      expect(second.y - first.y).toBeCloseTo((31 / 1350) * 100, 3);
      expect(first.y).toBeCloseTo(anchorY, 6);

      const opponent = makeStack({
        ownedByPlayer: false,
        cards: [makeCard({ index: 0 }), makeCard({ uuid: 'b', index: 1 })]
      });
      const opponentFirst = stackCardPosition(opponent, 0);
      const opponentSecond = stackCardPosition(opponent, 1);
      expect(opponentSecond.y).toBeLessThan(opponentFirst.y);
    });

    it('compresses the y distance for stacks with more than five cards', () => {
      const cards = Array.from({ length: 7 }, (_, i) => makeCard({ uuid: `c${i}`, index: i }));
      const stack = makeStack({ cards });
      const step = stackCardPosition(stack, 1).y - stackCardPosition(stack, 0).y;

      // (31px step * (breakpoint - 1) / maxIndex) instead of the full step
      expect(step).toBeCloseTo(((31 / 1350) * 100 * 4) / 6, 3);
    });
  });

  describe('stackCardExpandedPosition', () => {
    it('spreads cards horizontally around the collapsed stack position', () => {
      const cards = [makeCard({ index: 0 }), makeCard({ uuid: 'b', index: 1 })];
      const stack = makeStack({ cards });
      const expandedFirst = stackCardExpandedPosition(stack, 0);
      const expandedSecond = stackCardExpandedPosition(stack, 1);
      const collapsedX = stackTargetX(stack);

      expect(expandedFirst.x).toBeGreaterThan(collapsedX);
      expect(expandedSecond.x).toBeLessThan(collapsedX);
      // The offset mirrors the former 90px expanded xOffset on both sides.
      expect(expandedFirst.x - expandedSecond.x).toBeCloseTo(2 * (90 / 2400) * 100, 2);
    });

    it('moves all cards towards the stage center vertically', () => {
      const stack = makeStack({ cards: [makeCard({ index: 0 })] });
      const anchorY = zoneAnchor(stack).y;
      const expanded = stackCardExpandedPosition(stack, 0);

      expect(expanded.y).toBeCloseTo(anchorY + (50 - anchorY) * 0.13, 3);
    });
  });

  describe('stackCardAngle', () => {
    it('flips opponent cards by 180 degrees', () => {
      const playerAngle = stackCardAngle(makeStack(), 0, { x: 10, y: 10 }, false);
      const opponentAngle = stackCardAngle(makeStack({ ownedByPlayer: false }), 0, { x: 10, y: 10 }, false);

      expect(opponentAngle - playerAngle).toBeCloseTo(180, 4);
    });

    it('derives a deterministic pseudo-random angle from the position', () => {
      const angle = stackCardAngle(makeStack(), 0, { x: 10, y: 10 }, false);
      const repeated = stackCardAngle(makeStack(), 0, { x: 10, y: 10 }, false);

      expect(angle).toBe(repeated);
      expect(stackRandomAngle(10 + 10)).toBe(angle);
    });
  });

  describe('stackDepth', () => {
    it('orders player colony stacks above neutral stacks', () => {
      const colony = stackDepth(makeStack({ zone: Zone.Colony, ownedByPlayer: true }));
      const neutral = stackDepth(makeStack({ zone: Zone.Neutral }));

      expect(colony).toBeGreaterThan(neutral);
    });
  });

  describe('stackMaxIndex', () => {
    it('returns the highest card index', () => {
      const stack = makeStack({
        cards: [makeCard({ index: 0 }), makeCard({ uuid: 'b', index: 3 }), makeCard({ uuid: 'c', index: 1 })]
      });

      expect(stackMaxIndex(stack)).toBe(3);
    });
  });

  describe('handCardPosition and handCardAngle', () => {
    it('fans hand cards from the right stage edge', () => {
      const hand = [makeHandCard({ index: 0 }), makeHandCard({ uuid: 'b', index: 1 })];
      const first = handCardPosition(hand[0], 2);
      const second = handCardPosition(hand[1], 2);

      expect(first.x).toBeCloseTo(PILE_POSITIONS.player.hand.x - (50 / 2400) * 100, 3);
      expect(second.x).toBeCloseTo(PILE_POSITIONS.player.hand.x, 3);
      expect(first.y).toBeGreaterThan(second.y);
      expect(handCardAngle(hand[0], 2)).toBeLessThan(handCardAngle(hand[1], 2));
    });

    it('tips the outer card edges outward, like the former renderer', () => {
      // Five cards: index 0 is the leftmost, index 4 the rightmost.
      const angles = [0, 1, 2, 3, 4].map(index => handCardAngle(makeHandCard({ index }), 5));

      // Positive CSS angles turn clockwise, so the leftmost card leans out to
      // the left and the rightmost card leans out to the right.
      expect(angles[0]).toBeLessThan(0);
      expect(angles[4]).toBeGreaterThan(0);
      // The angles stay contiguous around the fan's orientation.
      expect(Math.max(...angles) - Math.min(...angles)).toBeCloseTo(20, 6);
    });

    it('keeps the upside-down opponent fan contiguous around 180 degrees', () => {
      const angles = [0, 1, 2, 3, 4].map(index =>
        handCardAngle(makeHandCard({ index, ownedByPlayer: false }), 5)
      );

      angles.forEach(angle => expect(angle).toBeGreaterThan(160));
      angles.forEach(angle => expect(angle).toBeLessThan(220));
      expect(Math.max(...angles) - Math.min(...angles)).toBeCloseTo(20, 6);
    });

    it('mirrors the opponent fan above the stage', () => {
      const card = makeHandCard({ ownedByPlayer: false });
      const position = handCardPosition(card, 1);

      expect(position.y).toBeLessThan(5);
      expect(handCardAngle(card, 1)).toBeCloseTo(170, 6);
    });
  });

  describe('camera projection', () => {
    it('shrinks cards and drifts them away from the camera axis with distance', () => {
      const colonyAnchor = zoneAnchor(makeStack());
      const boardCard = projectStagePoint(colonyAnchor, CARD_DISTANCE.board);
      const expandedCard = projectStagePoint(colonyAnchor, CARD_DISTANCE.expanded);

      // Board cards render at ~0.44x of their texture size, expanded ones larger.
      expect(projectedScale(CARD_DISTANCE.board)).toBeCloseTo(0.4365, 3);
      expect(projectedScale(CARD_DISTANCE.expanded)).toBeCloseTo(0.4681, 3);
      expect(projectedScale(CARD_DISTANCE.near)).toBeCloseTo(1.6095, 3);
      // The colony anchor sits left of and below the camera axis: receding
      // board cards drift towards the axis, closer expanded ones away from it.
      expect(boardCard.x).toBeGreaterThan(colonyAnchor.x);
      expect(boardCard.y).toBeLessThan(colonyAnchor.y);
      expect(expandedCard.x).toBeLessThan(boardCard.x);
      expect(expandedCard.y).toBeGreaterThan(boardCard.y);
      // Points on the camera axis stay fixed.
      const onAxis = { x: 36.875, y: 50 };
      expect(projectStagePoint(onAxis, CARD_DISTANCE.board)).toEqual(onAxis);
    });

    it('builds projected placements with the distance-derived scale', () => {
      const placement = cardPlacement({ x: 5, y: 89.259 }, CARD_DISTANCE.board, CARD_TILT.board, 0, 8);

      expect(placement.position).toEqual(projectStagePoint({ x: 5, y: 89.259 }, CARD_DISTANCE.board));
      expect(placement.scale).toBeCloseTo(0.4365, 3);
      expect(placement.tilt).toBe(CARD_TILT.board);
      expect(placement.angle).toBe(0);
      expect(placement.depth).toBe(8);
    });
  });

  describe('handCardExpandPosition', () => {
    it('lifts the hovered card and spreads its siblings apart', () => {
      const hand = [
        makeHandCard({ index: 0 }),
        makeHandCard({ uuid: 'b', index: 1 }),
        makeHandCard({ uuid: 'c', index: 2 })
      ];
      const hovered = handCardExpandPosition(hand[1], 3, 1);
      const leftSibling = handCardExpandPosition(hand[0], 3, 1);
      const rightSibling = handCardExpandPosition(hand[2], 3, 1);
      const collapsedHovered = handCardPosition(hand[1], 3);

      expect(hovered.y).toBeLessThan(collapsedHovered.y);
      expect(leftSibling.x).toBeLessThan(handCardPosition(hand[0], 3).x);
      expect(rightSibling.x).toBeGreaterThan(handCardPosition(hand[2], 3).x);
    });
  });

  describe('zoneCornerPlacements', () => {
    it('creates four corners per zone with the corner rotations', () => {
      const corners = zoneCornerPlacements(ZONE_MARKERS[0]);

      expect(corners.length).toBe(4);
      // Clockwise CSS turns of the top-left bracket texture wrapping the
      // zone corners: TL, TR, BL, BR.
      expect(corners.map(c => c.angle)).toEqual([0, 90, 270, 180]);
    });

    it('places the top corners further inward than the bottom corners', () => {
      const zone = ZONE_MARKERS[0];
      const corners = zoneCornerPlacements(zone);
      const [topLeft, topRight, bottomLeft, bottomRight] = corners;

      expect(topLeft.position.x).toBeGreaterThan(bottomLeft.position.x);
      expect(topRight.position.x).toBeLessThan(bottomRight.position.x);
      expect(topLeft.position.y).toBeLessThan(bottomLeft.position.y);
    });

    it('insets and depths the opponent colony zone like the farthest zone, as in the former renderer', () => {
      const zoneOf = (id: string) => zoneCornerPlacements(ZONE_MARKERS.find(z => z.id == id)!);
      const [colonyTopLeft, , , colonyBottomRight] = zoneOf('opponentColony');
      const [orbitTopLeft, , , orbitBottomRight] = zoneOf('opponentOrbit');

      expect(colonyTopLeft.position.x).toBeGreaterThan(orbitTopLeft.position.x);
      expect(colonyBottomRight.depth).toBeGreaterThan(orbitBottomRight.depth);
    });
  });

  describe('constants', () => {
    it('keeps the CSS tilt signs and value indicator offsets', () => {
      expect(CARD_TILT.board).toBeGreaterThan(CARD_TILT.neutral);
      expect(VALUE_INDICATOR_OFFSETS.player.y).toBeLessThan(0);
      expect(VALUE_INDICATOR_OFFSETS.opponent.y).toBeGreaterThan(0);
    });
  });
});
