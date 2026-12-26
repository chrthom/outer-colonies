/**
 * Background and ambient FX configuration for the Canvas 2D layer.
 *
 * All positions and distances are fractions of the FX canvas (x fractions of
 * the width, y fractions of the height), replacing the former fixed
 * 2400×1350 scene pixel coordinates the textures were designed against, so the FX scale with the stage.
 */

export interface BackgroundOrb {
  cardId?: number;
  name: string;
  ring: number;
  distance: number;
}

export interface BackgroundRandomVessel {
  probability: number;
  vessel: string;
  startX: number;
  startY: number;
  startScale?: number;
  startAngle?: number;
  endX: number;
  endY: number;
  endScale?: number;
  endAngle?: number;
  combatOnly?: boolean;
  orbitOnly?: boolean;
  ease?: keyof typeof backgroundEasing;
}

/** Easing curves available for background transitions, mirroring the former background renderer's tween eases. */
export const backgroundEasing = {
  linear: (t: number) => t,
  quadIn: (t: number) => t * t,
  quadOut: (t: number) => 1 - (1 - t) * (1 - t),
  quadInOut: (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2),
  cubicIn: (t: number) => t * t * t,
  cubicOut: (t: number) => 1 - Math.pow(1 - t, 3),
  quintIn: (t: number) => Math.pow(t, 5),
  quintOut: (t: number) => 1 - Math.pow(1 - t, 5)
} as const;

class BackgroundConfig {
  readonly animation = {
    randomEventInterval: 1000,
    durationObjectTransition: 2500,
    durationNextRing: 1800,
    /** Stars background height as a fraction of the stage height (2400×1600 texture). */
    starsHeight: 1600 / 1350,
    /** Distance beyond the stage edge at which objects spawn or despawn. */
    offX: 2500 / 2400,
    offY: 2500 / 1350,
    minRingScale: 0.1,
    bigScale: 2.5,
    smallScale: 0.003,
    ringMaxScale: 1.3,
    orbScale: 1,
    orbX: 0.5 + 125 / 2400,
    orbYPlayer: 1 + 200 / 1350,
    orbYOpponent: -200 / 1350
  };

  readonly orbs: BackgroundOrb[] = [
    {
      name: 'vesta',
      ring: 3,
      distance: 1
    },
    {
      name: 'enceladus',
      ring: 5,
      distance: 1
    },
    {
      name: 'rhea',
      ring: 5,
      distance: 0.5
    },
    {
      name: 'iapetus',
      ring: 5,
      distance: 0.05
    },
    {
      name: 'ariel',
      ring: 6,
      distance: 1
    },
    {
      name: 'titania',
      ring: 6,
      distance: 0.3
    },
    {
      cardId: 146,
      name: 'europa',
      ring: 4,
      distance: 0.7
    },
    {
      cardId: 159,
      name: 'ganymed',
      ring: 4,
      distance: 0.4
    },
    {
      cardId: 317,
      name: 'kallisto',
      ring: 4,
      distance: 0.2
    },
    {
      cardId: 112,
      name: 'titan',
      ring: 5,
      distance: 0.4
    },
    {
      cardId: 432,
      name: 'oberon',
      ring: 6,
      distance: 0.1
    },
    {
      cardId: 433,
      name: 'triton',
      ring: 7,
      distance: 1
    },
    {
      cardId: 403,
      name: 'pluto',
      ring: 8,
      distance: 0.3
    }
  ];

  get defaultBackgroundOrbNames(): string[] {
    return this.orbs.filter(o => !o.cardId).map(o => o.name);
  }

  readonly rings = ['venus', 'earth', 'mars', 'belt', 'jupiter', 'saturn', 'uranus', 'neptun', 'kuiper'];

  readonly randomCombatEffects = {
    multiplier: 5,
    autogun: {
      probability: 0.1,
      /** Particle acceleration as stage fractions per second squared. */
      speed: { x: 20000 / 2400, y: 20000 / 1350 },
      /** Initial particle speed spread as stage fractions per second. */
      spread: { x: 5 / 2400, y: 5 / 1350 },
      maxScale: 1,
      lifetime: 800,
      frequency: 100,
      duration: this.animation.durationNextRing / 2
    },
    laser: {
      probability: 0.1,
      duration: 200,
      alpha: 0.5,
      /** Laser length as stage fractions. */
      range: { x: 2500 / 2400, y: 2500 / 1350 },
      colors: [0xff0000, 0x00ff00, 0x00aaff]
    },
    explosion: {
      probability: 0.08,
      duration: 3000,
      maxScale: 2,
      maxSpeed: { x: 5 / 2400, y: 5 / 1350 },
      minParticles: 8,
      maxParticles: 15,
      colors: ['white', 'blue']
    }
  };

  readonly randomVessels: BackgroundRandomVessel[] = [
    {
      probability: 0.004,
      vessel: 'freighter1',
      startX: 1 + 620 / 2400,
      startY: 0.4,
      startAngle: 15,
      startScale: 0.8,
      endX: -750 / 2400,
      endY: 0.6,
      endScale: 1
    },
    {
      probability: 0.006,
      vessel: 'freighter2',
      startX: 1 + 300 / 2400,
      startY: 0.4,
      startScale: 0.4,
      startAngle: -15,
      endX: 0,
      endY: 1 + 650 / 1350,
      endScale: 1.8,
      endAngle: 20,
      orbitOnly: true,
      ease: 'quadIn'
    },
    {
      probability: 0.004,
      vessel: 'freighter3',
      startX: -430 / 2400,
      startY: -300 / 1350,
      startScale: 0.5,
      endX: 1 - 100 / 2400,
      endY: 1 + 650 / 1350,
      endScale: 1.2,
      ease: 'quadIn'
    },
    {
      probability: 0.015,
      vessel: 'corvette1',
      startX: 300 / 2400,
      startY: 1 + 600 / 1350,
      startScale: 1.2,
      endX: 1 + 300 / 2400,
      endY: 200 / 1350,
      endScale: 0.2,
      combatOnly: true,
      ease: 'cubicOut'
    },
    {
      probability: 0.02,
      vessel: 'corvette1',
      startX: 0.75,
      startY: 1 + 450 / 1350,
      startScale: 0.3,
      startAngle: -80,
      endX: 0.5,
      endY: -150 / 1350,
      endScale: 0.1,
      endAngle: -100,
      combatOnly: true,
      ease: 'quadOut'
    },
    {
      probability: 0.012,
      vessel: 'corvette2',
      startX: -400 / 2400,
      startY: 0.2,
      endX: 1 + 400 / 2400,
      endY: 0.4,
      endScale: 0.9,
      endAngle: -10,
      combatOnly: true
    },
    {
      probability: 0.02,
      vessel: 'corvette2',
      startX: 0.3,
      startY: 1 + 120 / 1350,
      startScale: 0.2,
      startAngle: -100,
      endX: 0.4,
      endY: -60 / 1350,
      endScale: 0.1,
      endAngle: -90,
      combatOnly: true,
      ease: 'quadOut'
    },
    {
      probability: 0.014,
      vessel: 'corvette3',
      startX: 1000 / 2400,
      startY: 1 - 800 / 1350,
      startScale: 0.01,
      startAngle: -20,
      endX: -1050 / 2400,
      endY: 1 - 100 / 1350,
      endScale: 2,
      endAngle: 20,
      combatOnly: true,
      ease: 'quintIn'
    },
    {
      probability: 0.014,
      vessel: 'corvette3',
      startX: 0.3,
      startY: -400 / 1350,
      startScale: 0.8,
      startAngle: -170,
      endX: 1 + 1000 / 2400,
      endY: 0.4,
      endScale: 1.5,
      endAngle: -140,
      combatOnly: true,
      ease: 'cubicIn'
    },
    {
      probability: 0.005,
      vessel: 'station1',
      startX: 1 + 185 / 2400,
      startY: 0.7,
      endX: -185 / 2400,
      endY: 0.75,
      endAngle: 70,
      orbitOnly: true
    },
    {
      probability: 0.02,
      vessel: 'torpedos1',
      startX: 0.6,
      startY: 0.5,
      startScale: 0.01,
      endX: 1 + 500 / 2400,
      endY: 1 + 1000 / 1350,
      endScale: 2,
      combatOnly: true,
      ease: 'cubicIn'
    },
    {
      probability: 0.02,
      vessel: 'torpedos1',
      startX: 0.4,
      startY: 0.4,
      startScale: 0.01,
      startAngle: 130,
      endX: -1000 / 2400,
      endY: 0.5,
      endScale: 2,
      combatOnly: true,
      ease: 'cubicIn'
    },
    {
      probability: 0.004,
      vessel: 'asteroid1',
      startX: -450 / 2400,
      startY: 0.7,
      startAngle: -40,
      endX: 1 + 450 / 2400,
      endY: 0.9,
      endAngle: -80
    },
    {
      probability: 0.005,
      vessel: 'asteroid1',
      startX: -90 / 2400,
      startY: 0.4,
      startScale: 0.2,
      endX: 1,
      endY: -90 / 1350,
      endAngle: -50
    }
  ];
}

export const backgroundConfig = new BackgroundConfig();
