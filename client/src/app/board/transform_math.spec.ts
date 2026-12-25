import { buildCardTransform, decomposeCardTransform, rectCenterToStagePercent } from './transform_math';

describe('transform_math', () => {
  describe('buildCardTransform', () => {
    it('composes perspective, stage position, scale, tilt, and angle', () => {
      const transform = buildCardTransform({ x: 50, y: 25 }, 1.2, 30, -10);

      expect(transform).toContain('perspective(2400px)');
      expect(transform).toContain('translate3d(50cqw, 25cqh, 0)');
      expect(transform).toContain('scale(1.2)');
      expect(transform).toContain('rotateX(30deg)');
      expect(transform).toContain('rotateZ(-10deg)');
      expect(transform).toContain('translate(-50%, -50%)');
    });
  });

  describe('decomposeCardTransform', () => {
    it('round-trips scale, tilt, and angle of a composed card transform', () => {
      // Same composition as buildCardTransform, with resolved pixel units:
      // translate3d -> scale -> rotateX -> rotateZ.
      const matrix = new DOMMatrix().translate(40, 60, 0).scale(1.14).rotateAxisAngle(1, 0, 0, 30).rotate(12);

      const decomposed = decomposeCardTransform(matrix);

      expect(decomposed.scale).toBeCloseTo(1.14, 2);
      expect(decomposed.tiltDeg).toBeCloseTo(30, 1);
      expect(decomposed.angleDeg).toBeCloseTo(12, 1);
    });

    it('preserves negative tilts and angles', () => {
      const matrix = new DOMMatrix().scale(1).rotateAxisAngle(1, 0, 0, 5).rotate(-170);

      const decomposed = decomposeCardTransform(matrix);

      expect(decomposed.tiltDeg).toBeCloseTo(5, 1);
      expect(decomposed.angleDeg).toBeCloseTo(-170, 1);
    });

    it('returns the identity placement for untransformed elements', () => {
      const decomposed = decomposeCardTransform(new DOMMatrix());

      expect(decomposed.scale).toBe(1);
      expect(decomposed.tiltDeg).toBe(0);
      expect(decomposed.angleDeg).toBe(0);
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
