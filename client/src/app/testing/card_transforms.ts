/**
 * Extracts the card's stage position from a board card transform string: the
 * second `translate3d`, which positions the card relative to the perspective
 * anchor (the first `translate3d` anchors the perspective divide at the former
 * camera axis). The anchor offset is added back, so the returned point is the
 * stage position in container query percent, independent of how the browser
 * serialized the numbers.
 */
export function cardTransformPosition(transform: string): { x: number; y: number } {
  const matches = Array.from(transform.matchAll(/translate3d\(([-\d.]+)cqw,\s*([-\d.]+)cqh/g));
  if (matches.length < 2) {
    throw new Error(`Expected a positioning translate3d after the anchor in transform: ${transform}`);
  }
  return {
    x: Number(matches[1][1]) + Number(matches[0][1]),
    y: Number(matches[1][2]) + Number(matches[0][2])
  };
}

/**
 * Extracts the uniform scale factor from a board card transform string.
 */
export function cardTransformScale(transform: string): number {
  const match = transform.match(/scale\(([\d.]+)\)/);
  if (!match) {
    throw new Error(`Expected a scale() in transform: ${transform}`);
  }
  return Number(match[1]);
}
