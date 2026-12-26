import { CAMERA_ORIGIN, CARD_SIZE, StagePoint } from './board_layout';

/**
 * Stage point (in container query units) where the perspective divide of
 * `buildCardTransform` anchors: the former camera axis at (885, 675) on the
 * reference stage, shifted by the card element's transform origin (the center
 * of its resting box at the stage's top-left corner, half the card size).
 */
export const PROJECTION_ANCHOR = {
  x: CAMERA_ORIGIN.x - CARD_SIZE.width / 2,
  y: CAMERA_ORIGIN.y - CARD_SIZE.height / 2
} as const;

/**
 * Perspective distance of the card foreshortening: `100cqw` equals the 2400px
 * reference stage width, so the divide scales with the stage like every other
 * geometry value.
 */
const PROJECTION_DISTANCE = '100cqw';

/**
 * CSS transform template for a board card, reproducing the former perspective
 * camera projection. The outer `translate3d` moves the perspective divide's
 * anchor to the former camera axis (885, 675), so tilted cards foreshorten
 * towards it with the former keystone lean instead of towards the element's
 * resting origin at the stage corner. The inner `translate3d` then positions
 * the card relative to that axis in stage-relative units, and the
 * `translate(-50%, -50%)` centering shift sits between the positioning and
 * the linear functions, so `scale`, `rotateX` and `rotateZ` grow and turn
 * the card around the target point instead of rotating and scaling the
 * centering offset itself.
 */
export function buildCardTransform(
  position: StagePoint,
  scale: number,
  tiltDeg: number,
  angleDeg: number
): string {
  return (
    `translate3d(${PROJECTION_ANCHOR.x}cqw, ${PROJECTION_ANCHOR.y}cqh, 0) ` +
    `perspective(${PROJECTION_DISTANCE}) ` +
    `translate3d(${position.x - PROJECTION_ANCHOR.x}cqw, ${position.y - PROJECTION_ANCHOR.y}cqh, 0) ` +
    `translate(-50%, -50%) scale(${scale}) rotateX(${tiltDeg}deg) rotateZ(${angleDeg}deg)`
  );
}

/**
 * Converts a DOM rect center into stage-relative percentages, using the
 * stage rect the board renders into.
 */
export function rectCenterToStagePercent(rect: DOMRect, stageRect: DOMRect): StagePoint {
  const width = stageRect.width || 1;
  const height = stageRect.height || 1;
  return {
    x: (((rect.left + rect.right) / 2 - stageRect.left) / width) * 100,
    y: (((rect.top + rect.bottom) / 2 - stageRect.top) / height) * 100
  };
}
