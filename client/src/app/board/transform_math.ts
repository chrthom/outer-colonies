import { StagePoint } from './board_layout';

/**
 * CSS transform template for a board card. A per-card `perspective()` gives
 * the rotated card face its foreshortening and `translate3d` positions it in
 * stage-relative units. The `translate(-50%, -50%)` centering shift sits
 * between the positioning and the linear functions, so `scale`, `rotateX` and
 * `rotateZ` grow and turn the card around the target point instead of
 * rotating and scaling the centering offset itself.
 */
export function buildCardTransform(
  position: StagePoint,
  scale: number,
  tiltDeg: number,
  angleDeg: number
): string {
  return (
    `perspective(2400px) translate3d(${position.x}cqw, ${position.y}cqh, 0) ` +
    `translate(-50%, -50%) scale(${scale}) rotateX(${tiltDeg}deg) rotateZ(${angleDeg}deg)`
  );
}

/**
 * Decomposes a computed `transform` matrix of a board card back into its
 * placement state. Only used to recover the interpolated mid-flight placement
 * when an animation is interrupted by a new target.
 *
 * The matrix is expected to be the flattened product of a uniform scale, an
 * X-axis tilt, and an in-plane Z rotation (the perspective part is small
 * enough to be neglected for the recovery precision needed here).
 *
 * Chromium's DOMMatrix properties label the entries transposed to the CSS
 * column-vector matrix, and CSS `scale()` only scales x and y. For
 * `scale(s)·rotateX(t)·rotateZ(a)` this yields the readable entries
 * `m11 = s·cos(a)`, `m21 = -s·sin(a)`, `m32 = -s·sin(t)` and `m33 = cos(t)`.
 */
export function decomposeCardTransform(matrix: DOMMatrix): {
  scale: number;
  tiltDeg: number;
  angleDeg: number;
} {
  if (matrix.isIdentity || (matrix.m11 == 0 && matrix.m21 == 0)) {
    return { scale: 1, tiltDeg: 0, angleDeg: 0 };
  }
  const scale = Math.hypot(matrix.m11, matrix.m21);
  const safeScale = scale > 1e-6 ? scale : 1;
  // m11 = s·cos(angle), m21 = -s·sin(angle)
  const angleDeg = (Math.atan2(-matrix.m21, matrix.m11) * 180) / Math.PI;
  // m32 = -s·sin(tilt), m33 = cos(tilt)
  const tiltDeg = (Math.atan2(-matrix.m32 / safeScale, matrix.m33) * 180) / Math.PI;
  return { scale: safeScale, tiltDeg, angleDeg };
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
