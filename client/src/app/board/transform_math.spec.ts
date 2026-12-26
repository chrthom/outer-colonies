import { buildCardTransform, PROJECTION_ANCHOR, rectCenterToStagePercent } from './transform_math';

describe('transform_math', () => {
  describe('buildCardTransform', () => {
    it('anchors the perspective divide at the former camera axis', () => {
      expect(PROJECTION_ANCHOR.x).toBeCloseTo(28.3125, 4); // (885 - 411/2) / 2400 * 100
      expect(PROJECTION_ANCHOR.y).toBeCloseTo(29.2222, 4); // (675 - 561/2) / 1350 * 100
    });

    it('composes perspective, stage position, scale, tilt, and angle', () => {
      const transform = buildCardTransform({ x: 50, y: 25 }, 1.2, 30, -10);

      expect(transform).toContain(`translate3d(${PROJECTION_ANCHOR.x}cqw, ${PROJECTION_ANCHOR.y}cqh, 0)`);
      expect(transform).toContain('perspective(100cqw)');
      // The positioning translate is relative to the perspective anchor.
      expect(transform).toContain(
        `translate3d(${50 - PROJECTION_ANCHOR.x}cqw, ${25 - PROJECTION_ANCHOR.y}cqh, 0)`
      );
      expect(transform).toContain('scale(1.2)');
      expect(transform).toContain('rotateX(30deg)');
      expect(transform).toContain('rotateZ(-10deg)');
      expect(transform).toContain('translate(-50%, -50%)');
    });
  });

  describe('rectCenterToStagePercent', () => {
    it('converts a rect center into stage-relative percentages', () => {
      const stage = new DOMRect(100, 50, 1000, 500);
      const rect = new DOMRect(550, 270, 100, 60);

      const point = rectCenterToStagePercent(rect, stage);

      expect(point.x).toBeCloseTo(50, 5); // (600 - 100) / 1000
      expect(point.y).toBeCloseTo(50, 5); // (300 - 50) / 500
    });

    it('converts a centered rect into mid-stage percentages', () => {
      const point = rectCenterToStagePercent(new DOMRect(45, 45, 10, 10), new DOMRect(0, 0, 100, 100));

      expect(point.x).toBeCloseTo(50, 5);
      expect(point.y).toBeCloseTo(50, 5);
    });

    it('handles degenerate stage rects without dividing by zero', () => {
      const point = rectCenterToStagePercent(new DOMRect(0, 0, 10, 10), new DOMRect(0, 0, 0, 0));

      expect(Number.isFinite(point.x)).toBeTrue();
      expect(Number.isFinite(point.y)).toBeTrue();
    });
  });
});
