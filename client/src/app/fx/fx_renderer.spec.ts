import { BattleType, TurnPhase } from '@shared/config/enums';
import { ClientAttack, ClientState, emptyClientState } from '@shared/interfaces/client_state';
import { backgroundConfig } from '../config/background';
import { FxLayers, FxRenderer, FxRuntime } from './fx_renderer';
import { makeState } from '../testing/game_service_stubs';

/** Manually driven runtime: frames and timers only advance when the spec wants. */
class ManualRuntime implements FxRuntime {
  readonly scheduled: Array<{ delayMs: number; callback: () => void }> = [];
  private frameCallback?: () => void;
  private frameHandle = 0;
  private nextHandle = 1;
  cancelled = 0;

  requestFrame(callback: () => void): unknown {
    this.frameCallback = callback;
    this.frameHandle = this.nextHandle++;
    return this.frameHandle;
  }

  cancelFrame(handle: unknown): void {
    if (handle == this.frameHandle) {
      this.frameCallback = undefined;
      this.cancelled++;
    }
  }

  schedule(delayMs: number, callback: () => void): () => void {
    const entry = { delayMs, callback };
    this.scheduled.push(entry);
    return () => {
      const index = this.scheduled.indexOf(entry);
      if (index >= 0) this.scheduled.splice(index, 1);
    };
  }

  /** Fires the pending animation frame with the given delta. */
  fireFrame(): void {
    this.frameCallback?.();
  }
}

function makeLayers(): FxLayers {
  const background = document.createElement('canvas');
  const overlay = document.createElement('canvas');
  return {
    background: background.getContext('2d')!,
    overlay: overlay.getContext('2d')!
  };
}

let images: Map<string, HTMLImageElement>;

function makeRenderer(): { renderer: FxRenderer; runtime: ManualRuntime } {
  const layers = makeLayers();
  const runtime = new ManualRuntime();
  // The getImage closure must read the module-level map that makeImage()
  // writes to; a local map here would shadow it and leave every draw path
  // taking its "image missing" branch while the suite stays green.
  const renderer = new FxRenderer(layers, key => images.get(key), runtime);
  renderer.resize(100, 100, 1);
  return { renderer, runtime };
}

function makeImage(key: string): HTMLImageElement {
  const img = new Image(100, 60);
  img.src = `data:image/png;base64,${btoa(key)}`;
  images.set(key, img);
  return img;
}

/** Creates a genuinely loaded image so the draw pipeline executes in specs. */
async function makeLoadedImage(key: string): Promise<HTMLImageElement> {
  const canvas = document.createElement('canvas');
  canvas.width = 240;
  canvas.height = 135;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ff0000';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const img = new Image();
  img.src = canvas.toDataURL();
  await img.decode();
  images.set(key, img);
  return img;
}

function makeAttack(over: Partial<ClientAttack> = {}): ClientAttack {
  return {
    sourceRootUUID: 'src-root',
    sourceSubUUID: 'src-sub',
    targetUUID: 'target',
    pointDefense: 0,
    shield: 0,
    armour: 0,
    damage: 0,
    ...over
  };
}

describe('FxRenderer', () => {
  beforeEach(() => {
    images = new Map<string, HTMLImageElement>();
  });

  describe('lifecycle', () => {
    it('starts and stops the animation loop and cancels scheduled callbacks', () => {
      const { renderer, runtime } = makeRenderer();

      expect(renderer.isRunning).toBeFalse();
      renderer.start();
      expect(renderer.isRunning).toBeTrue();

      renderer.setGameMode(true);
      // The ambient event scheduler queued its first tick.
      expect(runtime.scheduled.length).toBeGreaterThan(0);

      renderer.stop();
      expect(renderer.isRunning).toBeFalse();
      expect(runtime.cancelled).toBeGreaterThan(0);
      expect(runtime.scheduled.length).toBe(0);
    });

    it('resizes both canvas layers with the device pixel ratio', () => {
      const { renderer } = makeRenderer();

      renderer.resize(200, 100, 2);

      const layers = (renderer as unknown as { layers: FxLayers }).layers;
      expect(layers.background.canvas.width).toBe(400);
      expect(layers.background.canvas.height).toBe(200);
      expect(layers.overlay.canvas.width).toBe(400);
    });

    it('cancels pending scheduled callbacks when the scene resets', () => {
      const { renderer, runtime } = makeRenderer();
      renderer.setGameMode(true);
      // The ambient event scheduler queued its first tick.
      expect(runtime.scheduled.length).toBeGreaterThan(0);

      renderer.setGameMode(false);

      // A pending tick must not fire into the fresh (matchmaking) scene and
      // re-arm itself there; the former scene-bound timers died with the scene.
      expect(runtime.scheduled.length).toBe(0);
    });
  });

  describe('drawing', () => {
    it('draws loaded images onto both canvas layers', async () => {
      const { renderer } = makeRenderer();
      await makeLoadedImage('background_sun');
      await makeLoadedImage('flare_red');

      renderer.burst(0.5, 0.5, makeAttack({ damage: 1 }));
      renderer.update(16);

      const layers = (renderer as unknown as { layers: FxLayers }).layers;
      // The sun sits at (0, 0.25) with scale 2 on the 100x100 spec canvas.
      const sunPixel = layers.background.getImageData(5, 25, 1, 1).data;
      expect(sunPixel[3]).toBeGreaterThan(0);
      // The burst flares spawn at the canvas center on the overlay layer.
      const center = layers.overlay.getImageData(45, 45, 10, 10).data;
      let overlayDrawn = false;
      for (let i = 3; i < center.length; i += 4) {
        if (center[i] > 0) {
          overlayDrawn = true;
          break;
        }
      }
      expect(overlayDrawn).toBeTrue();
    });

    it('skips repainting while nothing is active', () => {
      const { renderer } = makeRenderer();
      const layers = (renderer as unknown as { layers: FxLayers }).layers;
      const clearSpy = spyOn(layers.background, 'clearRect').and.callThrough();

      renderer.update(16); // settling frame after the resize
      expect(clearSpy).toHaveBeenCalled();
      clearSpy.calls.reset();

      renderer.update(16);
      renderer.update(16);

      expect(clearSpy).not.toHaveBeenCalled();
    });
  });

  describe('game mode', () => {
    it('activates ring and orb tracking on entering game mode and resets on leaving', () => {
      const { renderer } = makeRenderer();
      renderer.setGameMode(true);

      const internal = renderer as unknown as {
        ring?: { key: string };
        playerOrb: string;
        opponentOrb: string;
        images: Array<{ key: string }>;
      };
      expect(internal.ring).toBeDefined();
      expect(internal.playerOrb).not.toBe(internal.opponentOrb);
      // The ring must be queued for drawing, not just tracked internally.
      expect(internal.images.some(image => image.key == internal.ring!.key)).toBeTrue();

      renderer.setGameMode(false);

      const reset = renderer as unknown as { ring: unknown; images: unknown[] };
      expect(reset.ring).toBeUndefined();
      expect(reset.images.length).toBe(0);
    });

    it('caches tinted ring variants at the texture resolution', async () => {
      const { renderer } = makeRenderer();
      await makeLoadedImage(`background_ring_${backgroundConfig.rings[0]}`);
      spyOn(Math, 'random').and.returnValue(0.5);

      renderer.setGameMode(true);
      renderer.update(16);

      const cache = (renderer as unknown as { tintCache: Map<string, HTMLCanvasElement> }).tintCache;
      expect(cache.size).toBeGreaterThan(0);
      const [cached] = cache.values();
      // The ring texture (240×135 in specs) must not be downscaled into the
      // cache, so drawing it at stage scale stays crisp.
      expect(cached.width).toBe(240);
      expect(cached.height).toBe(135);
    });
  });

  describe('attack bursts', () => {
    it('spawns two flares per damage and shield value on burst()', () => {
      const { renderer } = makeRenderer();
      makeImage('flare_red');
      makeImage('flare_blue');
      makeImage('flare_yellow');
      makeImage('flare_white');

      renderer.burst(0.5, 0.5, makeAttack({ shield: 3, damage: 2 }));

      renderer.update(16);
      // yellow: round((3 + 0 + 2) / 3) = 2, blue: 3 * 2 = 6, red: 2 * 2 = 4
      expect(renderer.particleCount).toBe(2 + 6 + 4);
    });

    it('expires burst particles after their lifetime', () => {
      const { renderer } = makeRenderer();
      makeImage('flare_red');

      renderer.burst(0.5, 0.5, makeAttack({ damage: 1 }));
      renderer.update(16);
      expect(renderer.particleCount).toBe(2);

      renderer.update(1600);
      expect(renderer.particleCount).toBe(0);
    });

    it('bursts the Sol reward on the Sol gain text once the overlay reveals it', () => {
      const { renderer, runtime } = makeRenderer();
      renderer.resize(2400, 1350, 1);
      makeImage('flare_blue');
      spyOn(Math, 'random').and.returnValue(0.5);

      renderer.gameOverBurst({ won: true, sol: 80 });
      renderer.update(16);

      // The former renderer exploded the particles only when the Sol text
      // appeared (3100ms after the match ended), not right away.
      expect(renderer.particleCount).toBe(0);
      expect(runtime.scheduled.length).toBe(1);
      expect(runtime.scheduled[0].delayMs).toBe(3100);

      runtime.scheduled[0].callback();
      renderer.update(16);

      expect(renderer.particleCount).toBe(16);
      const particles = (renderer as unknown as { particles: Array<{ key: string; x: number; y: number }> })
        .particles;
      expect(particles[0].key).toBe('flare_blue');
      expect(particles[0].x).toBeCloseTo(0.5, 2);
      // The burst sits on the Sol gain text below the banner center (68.5%
      // of the reference stage height for the winner).
      expect(particles[0].y).toBeCloseTo(0.685, 2);
    });

    it('schedules no game over burst without a Sol reward', () => {
      const { renderer, runtime } = makeRenderer();

      renderer.gameOverBurst({ won: false, sol: 0 });

      expect(runtime.scheduled.length).toBe(0);
    });
  });

  describe('background transitions', () => {
    it('moves to the active player orb in the build phase', () => {
      const { renderer } = makeRenderer();
      renderer.setGameMode(true);
      spyOn(Math, 'random').and.returnValue(0.5);

      const state: ClientState = {
        ...emptyClientState,
        turnPhase: TurnPhase.Build,
        playerIsActive: true
      };
      renderer.updateGameState(state);

      const internal = renderer as unknown as {
        targetRing: number | undefined;
        isColonyOrb: boolean | undefined;
      };
      expect(internal.targetRing).toBeDefined();
      expect(internal.isColonyOrb).toBeTrue();
    });

    it('moves to the defender colony orb during raid combat', () => {
      const { renderer } = makeRenderer();
      renderer.setGameMode(true);
      spyOn(Math, 'random').and.returnValue(0.5);

      const internal = renderer as unknown as {
        targetRing: number | undefined;
        isColonyOrb: boolean | undefined;
      };

      renderer.updateGameState({
        ...emptyClientState,
        turnPhase: TurnPhase.Build,
        playerIsActive: true
      } as ClientState);
      (renderer as unknown as { targetRing: undefined }).targetRing = undefined;
      (renderer as unknown as { isColonyOrb: undefined }).isColonyOrb = undefined;

      // The active player raids, so the defender is the opponent's colony.
      renderer.updateGameState({
        ...emptyClientState,
        turnPhase: TurnPhase.Combat,
        playerIsActive: true,
        battle: { ...emptyClientState.battle, type: BattleType.Raid }
      } as ClientState);

      expect(internal.targetRing).toBeDefined();
      expect(internal.isColonyOrb).toBeFalse();
    });

    it('completes the ring transition to ring 0 and tweens the ring into position', () => {
      const { renderer, runtime } = makeRenderer();
      spyOn(Math, 'random').and.returnValue(0);
      renderer.setGameMode(true);
      const fireScheduled = () => runtime.scheduled.splice(0).forEach(entry => entry.callback());
      const internal = () =>
        renderer as unknown as { ring?: { x: number; scale: number }; targetRing?: number };

      // Build phase: move to the player's colony orb so a colony orb is set.
      renderer.updateGameState(makeState({ turnPhase: TurnPhase.Build, playerIsActive: true }));
      fireScheduled();
      fireScheduled();
      fireScheduled();
      fireScheduled();
      renderer.update(20000);
      expect(internal().targetRing).toBeUndefined();

      // Combat without raid: the random ring pick is ring 0 ("venus").
      renderer.updateGameState(makeState({ turnPhase: TurnPhase.Combat, playerIsActive: true }));
      expect(internal().targetRing).toBe(0);
      fireScheduled();
      fireScheduled();
      fireScheduled();
      fireScheduled();
      renderer.update(20000);

      // The ring must be tweened from its small center creation placement to
      // a visible position instead of staying at the creation placement.
      const ring = internal().ring;
      expect(ring).toBeDefined();
      expect(ring!.x).toBeLessThan(0.5);
      expect(ring!.scale).toBeGreaterThan(0.01);
    });

    it('abandons the orb target when combat moves to a random ring', () => {
      const { renderer } = makeRenderer();
      renderer.setGameMode(true);
      spyOn(Math, 'random').and.returnValue(0);

      renderer.updateGameState(makeState({ turnPhase: TurnPhase.Build, playerIsActive: true }));
      const internal = renderer as unknown as { targetOrb: unknown };
      expect(internal.targetOrb).toBeDefined();

      // Non-raid combat with random < 0.5 picks the random-ring branch, which
      // must not keep the stale colony orb target alive.
      renderer.updateGameState(makeState({ turnPhase: TurnPhase.Combat, playerIsActive: true }));

      expect(internal.targetOrb).toBeUndefined();
    });

    it('runs ambient combat effects only while combat is active', () => {
      const { renderer, runtime } = makeRenderer();
      renderer.setGameMode(true);
      makeImage('flare_yellow');
      makeImage('flare_white');
      makeImage('flare_blue');
      spyOn(Math, 'random').and.returnValue(0);
      // The event tick schedules the combat effect callbacks (delay 0), whose
      // spawners emit particles once the renderer updates.
      const fireScheduled = () => runtime.scheduled.splice(0).forEach(entry => entry.callback());

      renderer.updateGameState(makeState({ turnPhase: TurnPhase.Build }));
      fireScheduled();
      fireScheduled();
      renderer.update(100);
      expect(renderer.particleCount).toBe(0);

      renderer.updateGameState(makeState({ turnPhase: TurnPhase.Combat }));
      fireScheduled();
      fireScheduled();
      renderer.update(100);

      expect(renderer.particleCount).toBeGreaterThan(0);
    });

    it('drops combat effects whose callbacks fire after the scene was reset', () => {
      const { renderer, runtime } = makeRenderer();
      renderer.setGameMode(true);
      makeImage('flare_yellow');
      makeImage('flare_white');
      makeImage('flare_blue');
      spyOn(Math, 'random').and.returnValue(0);
      const fireScheduled = () => runtime.scheduled.splice(0).forEach(entry => entry.callback());

      renderer.updateGameState(makeState({ turnPhase: TurnPhase.Combat }));
      // The event tick queues the delayed combat effect callbacks...
      fireScheduled();
      expect(runtime.scheduled.length).toBeGreaterThan(0);
      // ...but the scene is reset before they fire.
      renderer.setGameMode(false);
      fireScheduled();
      renderer.update(100);

      expect(renderer.particleCount).toBe(0);
    });
  });
});
