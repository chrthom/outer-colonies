import { BattleType, TurnPhase } from '@shared/config/enums';
import { constants } from '@shared/config/constants';
import { ClientAttack, ClientGameResult, ClientState } from '@shared/interfaces/client_state';
import { backgroundConfig, backgroundEasing, BackgroundOrb } from '../config/background';
import { animationConfig } from '../config/animation';
import { designConfig } from '../config/design';

/**
 * Reference stage size the background textures were designed against (e.g.
 * `ring_earth.png` covers 1400×700 of it). It only scales textures inside the
 * canvas; no board layout logic depends on it.
 */
const TEXTURE_STAGE = { width: 2400, height: 1350 } as const;

/** Rendering layers: the space background behind the board and bursts above it. */
export interface FxLayers {
  background: CanvasRenderingContext2D;
  overlay: CanvasRenderingContext2D;
}

/** Injectable browser functions so specs can drive the renderer deterministically. */
export interface FxRuntime {
  requestFrame(callback: () => void): unknown;
  cancelFrame(handle: unknown): void;
  schedule(delayMs: number, callback: () => void): () => void;
}

/** Default browser runtime using `requestAnimationFrame` and `setTimeout`. */
export const defaultFxRuntime: FxRuntime = {
  requestFrame: callback => globalThis.requestAnimationFrame(callback),
  cancelFrame: handle => globalThis.cancelAnimationFrame(handle as number),
  schedule: (delayMs, callback) => {
    const timerId = globalThis.setTimeout(callback, delayMs);
    return () => globalThis.clearTimeout(timerId);
  }
};

/** Drawable background image; `depth` mirrors the former renderer's depth tiers. */
interface FxImage {
  key: string;
  x: number;
  y: number;
  scale: number;
  angle: number;
  alpha: number;
  depth: number;
}

/** A canvas particle with fractional positions and per-axis velocities. */
interface FxParticle {
  key: string;
  layer: 'background' | 'overlay';
  x: number;
  y: number;
  vx: number;
  vy: number;
  gravityX: number;
  gravityY: number;
  elapsed: number;
  lifetime: number;
  scaleStart: number;
  scaleEnd: number;
  alphaStart: number;
  alphaEnd: number;
}

/** Particle spawn parameters shared by burst and emitter-style spawners. */
interface FxSpawnParams {
  key: string;
  speedMaxX: number;
  speedMaxY: number;
  speedMinFraction: number;
  gravityX: number;
  gravityY: number;
  lifetime: number;
  scaleStart: number;
  scaleEnd: number;
  alphaStart: number;
  alphaEnd: number;
  scaleMultiplier?: number;
}

/** A one-shot burst or emitting particle spawner. */
interface FxSpawner {
  layer: 'background' | 'overlay';
  x: number;
  y: number;
  /** Spawn interval in ms; `0` spawns the whole burst in one update. */
  frequency: number;
  remaining: number;
  sinceEmit: number;
  params: FxSpawnParams;
}

/** An active interpolation of numeric properties on a target object. */
interface FxTween {
  target: Record<string, number>;
  from: Record<string, number>;
  to: Record<string, number>;
  elapsed: number;
  duration: number;
  ease: (t: number) => number;
  onDone?: () => void;
}

/** A fading laser line. */
interface FxLaser {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  startAlpha: number;
  alpha: number;
  elapsed: number;
  duration: number;
}

/** Background image depth tiers, kept from the former renderer's depth config. */
const DEPTH = { ring: 100, orb: 200, effects: 300, vessel: 400 } as const;

/**
 * Tint cache bounds: textures cache at their natural resolution while their
 * long edge stays below the cap (the largest background texture is 1500px),
 * and the whole cache is dropped once its estimated size exceeds the budget.
 */
const TINT_CACHE_MAX_EDGE = 1600;
const TINT_CACHE_BUDGET_BYTES = 64 * 1024 * 1024;

/** Attack flare physics, ported from the former `AttackDamageIndicator` emitters. */
const ATTACK_FLARE = {
  speedMin: 200,
  speedMax: 500,
  gravityY: 15,
  scaleStart: 0.8,
  scaleEnd: 0
} as const;

/**
 * Game over Sol burst timing and banner geometry, kept in sync with the game
 * over indicator's CSS: the Sol text starts to appear 3100ms after the match
 * ended (2×800ms title/subtitle offsets + 1500ms fade), inside a banner that
 * is `clamp(320px, 51cqw, 1224px)` wide with the 1224×680 victory/defeat
 * texture, with the Sol text at 86.76% (winner) / 79.41% (loser) of the
 * banner height.
 */
const GAME_OVER_SOL = {
  delayMs: 3100,
  bannerWidthFraction: 0.51,
  bannerMinWidth: 320,
  bannerMaxWidth: 1224,
  bannerHeight: 680,
  solTextWinner: 0.8676,
  solTextLoser: 0.7941
} as const;

/**
 * Canvas 2D renderer for the space background (stars, sun, rings, orbs,
 * vessels, ambient combat effects) and the ADD-blended particle bursts
 * (attack and game over flares), replacing the former scene background,
 * particle emitters, and tweens.
 *
 * All positions are fractions of the canvas (x of the width, y of the height);
 * velocities and gravities are fractions per second. Driven by
 * `requestAnimationFrame` through `start()`, and directly testable through
 * `update(dtMs)`.
 */
export class FxRenderer {
  private readonly layers: FxLayers;
  private readonly runtime: FxRuntime;
  private readonly getImage: (key: string) => HTMLImageElement | undefined;
  private readonly tintCache = new Map<string, HTMLCanvasElement>();
  /** Approximate byte size of all cached tint variants. */
  private tintCacheBytes = 0;
  private readonly tweens: FxTween[] = [];
  private readonly particles: FxParticle[] = [];
  private readonly spawners: FxSpawner[] = [];
  private readonly lasers: FxLaser[] = [];
  private readonly images: FxImage[] = [];
  private readonly cancelers = new Set<() => void>();
  private width = 0;
  private height = 0;
  private running = false;
  private frameHandle?: unknown;
  private lastTimestamp?: number;
  /** Set when the scene changed outside the update loop and must be redrawn once. */
  private canvasDirty = true;
  /** Whether the previous update had active content (forces one settling frame). */
  private wasActive = false;

  private gameMode = false;
  private stars = { y: 0 };
  private sun = { x: 0, y: 0.25, scale: 2 };
  private ring?: FxImage;
  private orb?: FxImage;
  private playerOrb = '';
  private opponentOrb = '';
  private currentRing = 0;
  private targetRing?: number;
  private targetOrb?: BackgroundOrb;
  private isColonyOrb?: boolean;
  private combatActive = false;

  constructor(layers: FxLayers, getImage: (key: string) => HTMLImageElement | undefined, runtime: FxRuntime) {
    this.layers = layers;
    this.runtime = runtime;
    this.getImage = getImage;
    this.resetScene();
  }

  /** Whether the renderer's animation loop is currently running. */
  get isRunning(): boolean {
    return this.running;
  }

  /** Number of currently active particles (exposed for specs and diagnostics). */
  get particleCount(): number {
    return this.particles.length;
  }

  /** Starts the `requestAnimationFrame` render loop. */
  start(): void {
    if (this.running) return;
    this.running = true;
    this.lastTimestamp = undefined;
    this.requestFrame();
  }

  /** Stops the render loop and cancels all pending scheduled callbacks. */
  stop(): void {
    this.running = false;
    if (this.frameHandle !== undefined) {
      this.runtime.cancelFrame(this.frameHandle);
      this.frameHandle = undefined;
    }
    this.cancelers.forEach(cancel => cancel());
    this.cancelers.clear();
  }

  /** Resizes both canvas layers; sizes are CSS pixels, `dpr` scales the backing store. */
  resize(width: number, height: number, dpr: number): void {
    this.width = width;
    this.height = height;
    // Resizing the backing store clears the canvas, so the next update must redraw.
    this.canvasDirty = true;
    for (const ctx of [this.layers.background, this.layers.overlay]) {
      ctx.canvas.width = Math.max(1, Math.round(width * dpr));
      ctx.canvas.height = Math.max(1, Math.round(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      // Resizing also resets the context state: high-quality smoothing keeps
      // heavily downscaled textures (e.g. the 2000px sun at ~300px) free of
      // the aliasing stair steps the former WebGL renderer avoided with
      // mipmaps; browsers without the attribute keep their default filter.
      ctx.imageSmoothingQuality = 'high';
    }
  }

  /**
   * Switches between the plain matchmaking background (stars and sun) and the
   * full game background with rings, orbs, and ambient events.
   */
  setGameMode(active: boolean): void {
    if (this.gameMode == active) return;
    this.gameMode = active;
    this.canvasDirty = true;
    this.resetScene();
    if (active) {
      this.playerOrb = this.randomElement(backgroundConfig.defaultBackgroundOrbNames);
      this.opponentOrb = this.randomElement(
        backgroundConfig.defaultBackgroundOrbNames.filter(o => o != this.playerOrb)
      );
      this.ring = this.createRing(0, false);
      this.scheduleRandomEvents();
    }
  }

  /** Clears all game-scene objects, tweens, and effects back to the matchmaking background. */
  private resetScene(): void {
    // Pending scheduled callbacks (ambient event ticks, transition steps) must
    // not survive into a fresh scene; the former renderer's scene-bound timers
    // died with the scene shutdown, so leaving them armed would leak loops and
    // stale transition steps across leave/rejoin cycles.
    this.cancelers.forEach(cancel => cancel());
    this.cancelers.clear();
    this.targetRing = undefined;
    this.targetOrb = undefined;
    this.isColonyOrb = undefined;
    this.currentRing = 0;
    this.combatActive = false;
    this.ring = undefined;
    this.orb = undefined;
    this.images.length = 0;
    this.tweens.length = 0;
    this.particles.length = 0;
    this.spawners.length = 0;
    this.lasers.length = 0;
    this.stars.y = this.starsYForRing(0);
    this.sun = this.sunPlacement(0);
  }

  /**
   * Applies a new game state: tracks which colony orbs both players own,
   * updates ambient combat activity, and moves the ring/orb background with
   * the flow of the match, mirroring the former `Background.update`.
   */
  updateGameState(state: ClientState): void {
    if (!this.gameMode) return;
    this.canvasDirty = true;
    this.combatActive = state.turnPhase == TurnPhase.Combat;
    this.checkPlayerOrbs(state);
    if (state.turnPhase == TurnPhase.Combat && state.battle.type == BattleType.Raid) {
      if (this.isColonyOrb != !state.playerIsActive) {
        this.moveToOrb(state.playerIsActive ? this.opponentOrb : this.playerOrb, !state.playerIsActive);
      }
    } else if (state.turnPhase == TurnPhase.Combat) {
      if (this.isColonyOrb != undefined) {
        if (this.randomBoolean()) {
          // Moving to a random ring abandons the previous orb target; keeping
          // it would recreate the colony orb at the random battle ring and
          // scale the ring by the orb distance instead of a random scale.
          this.targetOrb = undefined;
          this.moveToRing(this.randomIndex(backgroundConfig.rings));
        } else {
          this.moveToOrb(this.randomElement(backgroundConfig.orbs).name);
        }
      }
    } else if (
      (state.turnPhase == TurnPhase.Start || state.turnPhase == TurnPhase.Build) &&
      this.isColonyOrb != state.playerIsActive
    ) {
      this.moveToOrb(state.playerIsActive ? this.playerOrb : this.opponentOrb, state.playerIsActive);
    }
  }

  /**
   * Spawns the attack damage flare burst at the target card position, blending
   * yellow, blue, white, and red flares per the attack's values.
   *
   * @param x Target x as a stage-width fraction.
   * @param y Target y as a stage-height fraction.
   */
  burst(x: number, y: number, attack: ClientAttack): void {
    const flares: Array<[string, number]> = [
      ['yellow', Math.round((attack.shield + attack.armour + attack.damage) / 3)],
      ['blue', attack.shield * 2],
      ['white', attack.armour * 2],
      ['red', attack.damage * 2]
    ];
    flares.filter(([, n]) => n > 0).forEach(([color, n]) => this.burstFlares(x, y, `flare_${color}`, n));
  }

  /**
   * Schedules the Sol reward flare burst on the Sol gain text, like the
   * former renderer: it fires only for a non-zero Sol reward and only once
   * the game over overlay reveals the Sol text — not right away when the
   * match ends. Leaving the match resets the scene, which cancels the
   * schedule like the former scene-bound tween died with the scene.
   */
  gameOverBurst(result: ClientGameResult): void {
    if (result.sol <= 0) return;
    this.schedule(GAME_OVER_SOL.delayMs, () => {
      this.burstFlares(0.5, this.solGainTextY(result.won), 'flare_blue', Math.round(result.sol / 5));
    });
  }

  /**
   * Stage-height fraction of the Sol gain text: derives the on-stage banner
   * box exactly like the game over indicator's CSS (including its clamps)
   * and places the burst at the winner/loser Sol text offset inside it.
   */
  private solGainTextY(won: boolean): number {
    const bannerWidth = Math.min(
      Math.max(GAME_OVER_SOL.bannerMinWidth, this.width * GAME_OVER_SOL.bannerWidthFraction),
      GAME_OVER_SOL.bannerMaxWidth
    );
    const bannerHeight = (bannerWidth / GAME_OVER_SOL.bannerMaxWidth) * GAME_OVER_SOL.bannerHeight;
    const solTextOffset = won ? GAME_OVER_SOL.solTextWinner : GAME_OVER_SOL.solTextLoser;
    return (this.height / 2 + (solTextOffset - 0.5) * bannerHeight) / this.height;
  }

  /**
   * Advances all tweens, spawners, particles, and lasers by `dtMs` and redraws
   * the canvas layers when anything moved or the scene changed. Called by the
   * render loop and directly by specs.
   */
  update(dtMs: number): void {
    const dt = dtMs / 1000;
    this.updateTweens(dtMs);
    this.updateSpawners(dtMs);
    this.updateParticles(dt);
    this.updateLasers(dtMs);
    // Repaint only while something moves (plus one settling frame to erase
    // remnants) or when the scene changed outside the loop; a static
    // background would otherwise cost two full-screen passes per frame.
    const active =
      this.tweens.length > 0 ||
      this.particles.length > 0 ||
      this.spawners.length > 0 ||
      this.lasers.length > 0 ||
      this.targetRing != undefined;
    if (active || this.wasActive || this.canvasDirty) {
      this.draw();
    }
    this.wasActive = active;
    this.canvasDirty = false;
  }

  private requestFrame(): void {
    if (!this.running) return;
    this.frameHandle = this.runtime.requestFrame(() => {
      this.frameHandle = undefined;
      if (!this.running) return;
      const now = performance.now();
      const delta = this.lastTimestamp === undefined ? 16 : Math.min(100, now - this.lastTimestamp);
      this.lastTimestamp = now;
      this.update(delta);
      this.requestFrame();
    });
  }

  private draw(): void {
    if (this.width == 0 || this.height == 0) return;
    const { background, overlay } = this.layers;
    background.clearRect(0, 0, this.width, this.height);
    overlay.clearRect(0, 0, this.width, this.height);
    this.drawStars(background);
    this.drawImage(background, { key: 'background_sun', ...this.sun, angle: 0, alpha: 1, depth: 0 }, false);
    this.images
      .slice()
      .sort((a, b) => a.depth - b.depth)
      .forEach(image => {
        if (image.depth < DEPTH.effects) this.drawImage(background, image, true);
      });
    background.globalCompositeOperation = 'lighter';
    this.lasers.forEach(laser => this.drawLaser(background, laser));
    this.drawParticles(background, 'background');
    background.globalCompositeOperation = 'source-over';
    this.images
      .slice()
      .sort((a, b) => a.depth - b.depth)
      .forEach(image => {
        if (image.depth >= DEPTH.effects) this.drawImage(background, image, true);
      });
    overlay.globalCompositeOperation = 'lighter';
    this.drawParticles(overlay, 'overlay');
    overlay.globalCompositeOperation = 'source-over';
  }

  private drawStars(ctx: CanvasRenderingContext2D): void {
    const img = this.getImage('background');
    if (!img || !img.complete) return;
    const h = backgroundConfig.animation.starsHeight * this.height;
    ctx.globalAlpha = designConfig.alpha.faded;
    ctx.drawImage(img, 0, this.stars.y * this.height, this.width, h);
    ctx.globalAlpha = 1;
  }

  private drawImage(ctx: CanvasRenderingContext2D, image: Omit<FxImage, never>, tinted: boolean): void {
    const img = this.getImage(image.key);
    if (!img || !img.complete) return;
    const w = image.scale * (img.naturalWidth / TEXTURE_STAGE.width) * this.width;
    const h = image.scale * (img.naturalHeight / TEXTURE_STAGE.height) * this.height;
    ctx.save();
    ctx.globalAlpha = image.alpha;
    ctx.translate(image.x * this.width, image.y * this.height);
    if (image.angle) ctx.rotate((image.angle * Math.PI) / 180);
    ctx.drawImage(tinted ? this.tintedImage(img, image.key, image.angle) : img, -w / 2, -h / 2, w, h);
    ctx.restore();
  }

  /**
   * Returns a cached corner-lit variant of the given image, approximating the
   * former renderer's per-corner tint: the corner matching the image angle stays
   * neutral while the others are darkened.
   */
  private tintedImage(
    img: HTMLImageElement,
    key: string,
    angle: number
  ): HTMLImageElement | HTMLCanvasElement {
    const corner = this.litCorner(angle);
    const cacheKey = `${key}:${corner}`;
    const cached = this.tintCache.get(cacheKey);
    if (cached) return cached;
    const canvas = document.createElement('canvas');
    // The tint is a smooth multiply gradient; caching at the texture's natural
    // resolution keeps ring and vessel textures crisp when they are drawn at
    // or above their native size. Only oversized textures are downscaled, so
    // the cache stays bounded per entry.
    const tintScale = Math.min(1, TINT_CACHE_MAX_EDGE / Math.max(img.naturalWidth, img.naturalHeight));
    canvas.width = Math.max(1, Math.round(img.naturalWidth * tintScale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * tintScale));
    // Rings pick a new random corner on every transition, so a long match
    // accumulates variants; dropping the whole cache at a memory budget keeps
    // it bounded while the currently visible variants rebuild lazily.
    if (this.tintCacheBytes + canvas.width * canvas.height * 4 > TINT_CACHE_BUDGET_BYTES) {
      this.tintCache.clear();
      this.tintCacheBytes = 0;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return img;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    // [lit x, lit y, dark x, dark y] in image-relative coordinates
    const corners: Record<number, [number, number, number, number]> = {
      0: [0, 0, 1, 1],
      1: [1, 1, 0, 0],
      2: [1, 0, 0, 1],
      3: [0, 1, 1, 0]
    };
    const [lx, ly, dx, dy] = corners[corner] ?? corners[0];
    const gradient = ctx.createLinearGradient(
      lx * canvas.width,
      ly * canvas.height,
      dx * canvas.width,
      dy * canvas.height
    );
    gradient.addColorStop(0, '#ffffff');
    gradient.addColorStop(1, '#666666');
    ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.globalCompositeOperation = 'destination-in';
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    this.tintCache.set(cacheKey, canvas);
    this.tintCacheBytes += canvas.width * canvas.height * 4;
    return canvas;
  }

  /** Maps an image angle to the corner sector that stays fully lit. */
  private litCorner(angle: number): number {
    const normalized = ((angle % 360) + 360) % 360;
    if (normalized < 45 || normalized >= 315) return 0;
    if (normalized < 135) return 1;
    if (normalized < 225) return 2;
    return 3;
  }

  private drawParticles(ctx: CanvasRenderingContext2D, layer: 'background' | 'overlay'): void {
    for (const particle of this.particles) {
      if (particle.layer != layer) continue;
      const img = this.getImage(particle.key);
      if (!img || !img.complete) continue;
      const progress = Math.min(1, particle.elapsed / particle.lifetime);
      const scale = particle.scaleStart + (particle.scaleEnd - particle.scaleStart) * progress;
      const alpha = particle.alphaStart + (particle.alphaEnd - particle.alphaStart) * progress;
      if (alpha <= 0 || scale <= 0) continue;
      const w = scale * (img.naturalWidth / TEXTURE_STAGE.width) * this.width;
      const h = scale * (img.naturalHeight / TEXTURE_STAGE.height) * this.height;
      ctx.globalAlpha = alpha;
      ctx.drawImage(img, particle.x * this.width - w / 2, particle.y * this.height - h / 2, w, h);
    }
    ctx.globalAlpha = 1;
  }

  private drawLaser(ctx: CanvasRenderingContext2D, laser: FxLaser): void {
    if (laser.alpha <= 0) return;
    ctx.save();
    ctx.globalAlpha = laser.alpha;
    ctx.strokeStyle = laser.color;
    ctx.shadowColor = laser.color;
    ctx.shadowBlur = 12;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(laser.x1 * this.width, laser.y1 * this.height);
    ctx.lineTo(laser.x2 * this.width, laser.y2 * this.height);
    ctx.stroke();
    ctx.restore();
  }

  private updateTweens(dtMs: number): void {
    for (let i = this.tweens.length - 1; i >= 0; i--) {
      const tween = this.tweens[i];
      tween.elapsed += dtMs;
      const progress = Math.min(1, tween.elapsed / tween.duration);
      const eased = tween.ease(progress);
      for (const key of Object.keys(tween.to)) {
        tween.target[key] = tween.from[key] + (tween.to[key] - tween.from[key]) * eased;
      }
      if (progress >= 1) {
        this.tweens.splice(i, 1);
        tween.onDone?.();
      }
    }
  }

  private updateParticles(dt: number): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const particle = this.particles[i];
      particle.elapsed += dt * 1000;
      if (particle.elapsed >= particle.lifetime) {
        this.particles.splice(i, 1);
        continue;
      }
      particle.vx += particle.gravityX * dt;
      particle.vy += particle.gravityY * dt;
      particle.x += particle.vx * dt;
      particle.y += particle.vy * dt;
    }
  }

  private updateSpawners(dtMs: number): void {
    for (let i = this.spawners.length - 1; i >= 0; i--) {
      const spawner = this.spawners[i];
      spawner.sinceEmit += dtMs;
      while (spawner.remaining > 0 && (spawner.frequency == 0 || spawner.sinceEmit >= spawner.frequency)) {
        this.particles.push(this.spawnParticle(spawner));
        spawner.remaining--;
        if (spawner.frequency > 0) spawner.sinceEmit -= spawner.frequency;
      }
      if (spawner.remaining == 0) {
        this.spawners.splice(i, 1);
      }
    }
  }

  private updateLasers(dtMs: number): void {
    for (let i = this.lasers.length - 1; i >= 0; i--) {
      const laser = this.lasers[i];
      laser.elapsed += dtMs;
      laser.alpha = laser.startAlpha * (1 - laser.elapsed / laser.duration);
      if (laser.elapsed >= laser.duration) this.lasers.splice(i, 1);
    }
  }

  private spawnParticle(spawner: FxSpawner): FxParticle {
    const params = spawner.params;
    const speed = params.speedMinFraction + Math.random() * (1 - params.speedMinFraction);
    const angle = Math.random() * 2 * Math.PI;
    const multiplier = params.scaleMultiplier ?? 1;
    return {
      key: params.key,
      layer: spawner.layer,
      x: spawner.x,
      y: spawner.y,
      vx: Math.cos(angle) * speed * params.speedMaxX,
      vy: Math.sin(angle) * speed * params.speedMaxY,
      gravityX: params.gravityX,
      gravityY: params.gravityY,
      elapsed: 0,
      lifetime: params.lifetime,
      scaleStart: params.scaleStart * multiplier,
      scaleEnd: params.scaleEnd * multiplier,
      alphaStart: params.alphaStart,
      alphaEnd: params.alphaEnd
    };
  }

  private tween<T extends object>(
    target: T,
    to: Partial<Record<keyof T, number>>,
    duration: number,
    ease: keyof typeof backgroundEasing,
    onDone?: () => void
  ): void {
    const from: Record<string, number> = {};
    for (const key of Object.keys(to)) {
      from[key] = (target as Record<string, number>)[key];
    }
    this.tweens.push({
      target: target as unknown as Record<string, number>,
      from,
      to: to as Record<string, number>,
      elapsed: 0,
      duration,
      ease: backgroundEasing[ease],
      onDone
    });
  }

  private schedule(delayMs: number, callback: () => void): void {
    const cancel = this.runtime.schedule(delayMs, () => {
      this.cancelers.delete(cancel);
      callback();
    });
    this.cancelers.add(cancel);
  }

  private scheduleRandomEvents(): void {
    this.schedule(backgroundConfig.animation.randomEventInterval, () => {
      // A callback scheduled during a match can fire after setGameMode(false)
      // reset the scene; don't animate the matchmaking background then.
      if (!this.gameMode) return;
      if (!this.targetRing) {
        this.animateRandomObjects();
        this.animateRandomCombatEffects();
      }
      this.scheduleRandomEvents();
    });
  }

  private checkPlayerOrbs(state: ClientState): void {
    state.cardStacks
      .filter(cs => cs.cards.slice(-1).pop()?.id == constants.colonyID)
      .forEach(cs => {
        const orb = backgroundConfig.orbs.find(o => o.cardId == cs.cards[0].id);
        if (orb) {
          if (cs.ownedByPlayer) this.playerOrb = orb.name;
          else this.opponentOrb = orb.name;
        }
      });
  }

  private moveToOrb(orb: string, playerOrb?: boolean): void {
    const backgroundOrb = backgroundConfig.orbs.find(o => o.name == orb);
    if (backgroundOrb) {
      this.targetOrb = backgroundOrb;
      this.isColonyOrb = playerOrb;
      this.moveToRing(this.targetOrb.ring);
    }
  }

  private moveToRing(ring: number): void {
    const alreadyInTransit = this.targetRing != undefined;
    this.targetRing = ring;
    if (!alreadyInTransit) this.transition(true);
  }

  /** One step of the chained ring/orb transition, ported from the former renderer's tween chain. */
  private transition(initial: boolean): void {
    if (this.targetRing == undefined) return;
    if (initial) {
      this.tweenOutCurrentObjects();
      this.tweenStarsAndSun();
    } else {
      if (this.targetOrb && this.nextRing == this.targetRing) {
        this.createOrbAndTweenToPosition(this.movingInwards);
      }
      if (this.currentRing != this.targetRing) {
        this.tweenRing();
      }
      this.currentRing = this.nextRing;
    }
    if (initial || this.currentRing != this.targetRing) {
      this.schedule(backgroundConfig.animation.durationNextRing, () => this.transition(false));
    } else {
      this.targetRing = undefined;
      this.targetOrb = undefined;
    }
  }

  private tweenOutCurrentObjects(): void {
    if (this.orb) {
      this.tweenOut(this.orb, this.targetRing == this.currentRing || this.movingInwards);
      this.orb = undefined;
    }
    if (this.targetRing == this.currentRing) {
      this.tweenRingToPosition();
    } else if (this.ring) {
      this.tweenOut(this.ring, this.movingInwards);
    }
  }

  private tweenStarsAndSun(): void {
    const duration =
      backgroundConfig.animation.durationNextRing * Math.abs(this.targetRing! - this.currentRing) +
      backgroundConfig.animation.durationObjectTransition;
    this.tween(this.stars, { y: this.starsYForRing(this.targetRing!) }, duration, 'quadInOut');
    this.tween(this.sun, this.sunPlacement(this.targetRing!), duration, 'quadInOut');
  }

  private tweenRing(): void {
    const nextRingImage = this.createRing(this.nextRing, this.movingInwards);
    if (this.nextRing == this.targetRing) {
      this.ring = nextRingImage;
      this.tweenRingToPosition();
    } else {
      this.tweenOut(nextRingImage, this.movingInwards);
    }
  }

  private createRing(ring: number, movingInwards: boolean): FxImage {
    const placement = movingInwards ? { x: 0.5, y: 0.5 } : this.outPlacement;
    const angle = Math.random() * 360 - 45;
    const image: FxImage = {
      key: `background_ring_${backgroundConfig.rings[ring]}`,
      x: placement.x,
      y: placement.y,
      scale: movingInwards ? backgroundConfig.animation.smallScale : backgroundConfig.animation.bigScale,
      angle,
      alpha: 1,
      depth: DEPTH.ring + ring
    };
    // Queue the ring for drawing like the orb; tweenOut()'s onDone splice and
    // resetScene() manage it from here on.
    this.images.push(image);
    return image;
  }

  private createOrbAndTweenToPosition(movingInwards: boolean): void {
    if (!this.targetOrb) return;
    const placement = movingInwards
      ? { x: 0.5, y: 0.5 }
      : {
          x: this.outPlacement.x,
          y: this.isColonyOrb ? 1 + backgroundConfig.animation.offY : -backgroundConfig.animation.offY
        };
    this.orb = {
      key: `background_orb_${this.targetOrb.name}`,
      x: placement.x,
      y: placement.y,
      scale: movingInwards ? backgroundConfig.animation.smallScale : backgroundConfig.animation.bigScale,
      angle: 0,
      alpha: 1,
      depth: DEPTH.orb
    };
    this.images.push(this.orb);
    this.tween(
      this.orb,
      {
        x: backgroundConfig.animation.orbX,
        y:
          this.isColonyOrb == true
            ? backgroundConfig.animation.orbYPlayer
            : this.isColonyOrb == false
              ? backgroundConfig.animation.orbYOpponent
              : 0.5,
        scale: backgroundConfig.animation.orbScale
      },
      backgroundConfig.animation.durationObjectTransition,
      'quintOut'
    );
  }

  private tweenOut(image: FxImage, movingInwards: boolean): void {
    const placement = movingInwards
      ? {
          x: image.x + (image.x - 0.5) * 4,
          y: image.y < 0.5 ? -backgroundConfig.animation.offY : 1 + backgroundConfig.animation.offY
        }
      : { x: 0.5, y: 0.5 };
    this.tween(
      image,
      {
        x: placement.x,
        y: placement.y,
        scale: movingInwards ? backgroundConfig.animation.bigScale : backgroundConfig.animation.smallScale
      },
      backgroundConfig.animation.durationObjectTransition,
      movingInwards ? 'quadIn' : 'quintOut',
      () => {
        const index = this.images.indexOf(image);
        if (index >= 0) this.images.splice(index, 1);
      }
    );
  }

  private tweenRingToPosition(): void {
    // Ring 0 is a valid target, so the guard must not rely on truthiness.
    if (!this.ring || this.targetRing == undefined) return;
    this.tween(
      this.ring,
      {
        x: Math.random(),
        y: Math.random(),
        scale: this.targetOrb
          ? this.targetOrb.distance
          : Math.max(
              backgroundConfig.animation.minRingScale,
              Math.random() * backgroundConfig.animation.ringMaxScale
            )
      },
      backgroundConfig.animation.durationObjectTransition,
      'quintOut'
    );
  }

  private animateRandomObjects(): void {
    backgroundConfig.randomVessels
      .filter(rv => !rv.combatOnly || this.combatActive)
      .filter(rv => !rv.orbitOnly || this.orb)
      .filter(rv => this.randomBoolean(rv.probability))
      .forEach(rv => {
        const vessel: FxImage = {
          key: `background_vessel_${rv.vessel}`,
          x: rv.startX,
          y: rv.startY,
          scale: rv.startScale ?? 1,
          angle: rv.startAngle ?? 0,
          alpha: 1,
          depth: DEPTH.vessel
        };
        this.images.push(vessel);
        this.tween(
          vessel,
          {
            x: rv.endX,
            y: rv.endY,
            scale: rv.endScale ?? rv.startScale ?? 1,
            ...(rv.endAngle != undefined || rv.startAngle != undefined
              ? { angle: rv.endAngle ?? rv.startAngle ?? 0 }
              : {})
          },
          backgroundConfig.animation.durationNextRing,
          rv.ease ?? 'linear',
          () => {
            const index = this.images.indexOf(vessel);
            if (index >= 0) this.images.splice(index, 1);
          }
        );
      });
  }

  private animateRandomCombatEffects(): void {
    if (!this.combatActive) return;
    const conf = backgroundConfig.randomCombatEffects;
    for (let i = 0; i < conf.multiplier; i++) {
      // The scheduled callbacks can fire after the scene was reset or combat
      // ended; guard each so no stray effect lands on the matchmaking background.
      if (this.randomBoolean(conf.autogun.probability)) {
        this.schedule(Math.random() * backgroundConfig.animation.randomEventInterval, () => {
          if (!this.combatActive) return;
          this.createAutogunFire();
        });
      }
      if (this.randomBoolean(conf.laser.probability)) {
        this.schedule(Math.random() * backgroundConfig.animation.randomEventInterval, () => {
          if (!this.combatActive) return;
          this.createLaserFire();
        });
      }
      if (this.randomBoolean(conf.explosion.probability)) {
        this.schedule(Math.random() * backgroundConfig.animation.randomEventInterval, () => {
          if (!this.combatActive) return;
          this.createExplosion();
        });
      }
    }
  }

  private createAutogunFire(): void {
    const conf = backgroundConfig.randomCombatEffects.autogun;
    const x = Math.random();
    const y = Math.random();
    const endScale = Math.pow(Math.random() * conf.maxScale, 2);
    const duration = (Math.random() + 0.5) * conf.duration;
    this.spawners.push({
      layer: 'background',
      x,
      y,
      frequency: conf.frequency,
      sinceEmit: conf.frequency,
      remaining: Math.ceil(duration / conf.frequency),
      params: {
        key: 'flare_yellow',
        speedMaxX: conf.spread.x,
        speedMaxY: conf.spread.y,
        speedMinFraction: 0,
        gravityX: (Math.random() - 0.5) * conf.speed.x * endScale,
        gravityY: (Math.random() - 0.5) * conf.speed.y * endScale,
        lifetime: conf.lifetime,
        scaleStart: Math.pow((Math.random() * conf.maxScale) / 2, 2),
        scaleEnd: endScale,
        alphaStart: 1,
        alphaEnd: 1
      }
    });
  }

  private createLaserFire(): void {
    const conf = backgroundConfig.randomCombatEffects.laser;
    const x = Math.random();
    const y = Math.random();
    const color = conf.colors[this.randomIndex(conf.colors)];
    this.lasers.push({
      x1: x,
      y1: y,
      x2: x + conf.range.x * (Math.random() - 0.5),
      y2: y + conf.range.y * (Math.random() - 0.5),
      color: `#${color.toString(16).padStart(6, '0')}`,
      startAlpha: conf.alpha,
      alpha: conf.alpha,
      elapsed: 0,
      duration: conf.duration
    });
  }

  private createExplosion(): void {
    const conf = backgroundConfig.randomCombatEffects.explosion;
    const x = Math.random();
    const y = Math.random();
    const lifetime = (Math.random() + 0.5) * conf.duration;
    const scale = Math.random() * conf.maxScale;
    const count = Math.round(Math.random() * (conf.maxParticles - conf.minParticles) + conf.minParticles);
    this.spawners.push({
      layer: 'background',
      x,
      y,
      frequency: 0,
      sinceEmit: 0,
      remaining: count,
      params: {
        key: `flare_${this.randomElement(conf.colors)}`,
        // Particle speed scales with the explosion size, as in the former renderer.
        speedMaxX: conf.maxSpeed.x * scale,
        speedMaxY: conf.maxSpeed.y * scale,
        speedMinFraction: 0,
        gravityX: 0,
        gravityY: 0,
        lifetime,
        scaleStart: 0.01,
        scaleEnd: scale,
        alphaStart: 1,
        alphaEnd: 0
      }
    });
  }

  /**
   * Spawns a one-shot flare burst like the former renderer's `explode()` calls.
   *
   * @param scaleMultiplier Optional extra size factor for the spawned flares.
   */
  private burstFlares(x: number, y: number, key: string, count: number, scaleMultiplier = 1): void {
    this.spawners.push({
      layer: 'overlay',
      x,
      y,
      frequency: 0,
      sinceEmit: 0,
      remaining: count,
      params: {
        key,
        speedMaxX: ATTACK_FLARE.speedMax / TEXTURE_STAGE.width,
        speedMaxY: ATTACK_FLARE.speedMax / TEXTURE_STAGE.height,
        speedMinFraction: ATTACK_FLARE.speedMin / ATTACK_FLARE.speedMax,
        gravityX: 0,
        gravityY: ATTACK_FLARE.gravityY / TEXTURE_STAGE.height,
        lifetime: animationConfig.attack.flare.lifetime,
        scaleStart: ATTACK_FLARE.scaleStart,
        scaleEnd: ATTACK_FLARE.scaleEnd,
        alphaStart: 1,
        alphaEnd: 1,
        scaleMultiplier
      }
    });
  }

  private sunPlacement(ring: number): { x: number; y: number; scale: number } {
    const rings = backgroundConfig.rings.length;
    return {
      x: ring / (rings * 2),
      y: (1 + ring / rings) / 4,
      scale: 2 / (Math.pow(ring, 2) + 1)
    };
  }

  private starsYForRing(ring: number): number {
    const conf = backgroundConfig.animation;
    return -((conf.starsHeight - 1) / (backgroundConfig.rings.length - 1)) * ring;
  }

  private get movingInwards(): boolean {
    return (this.targetRing ?? -1) < this.currentRing;
  }

  private get nextRing(): number {
    if (this.targetRing == this.currentRing) return this.targetRing;
    return this.movingInwards ? this.currentRing - 1 : this.currentRing + 1;
  }

  private get outPlacement(): { x: number; y: number } {
    const conf = backgroundConfig.animation;
    if (this.randomBoolean()) {
      return {
        x: this.randomBoolean() ? 1 + conf.offX : -conf.offX,
        y: (Math.random() - 0.25) * 2
      };
    }
    return {
      x: (Math.random() - 0.25) * 2,
      y: this.randomBoolean() ? 1 + conf.offY : -conf.offY
    };
  }

  private randomBoolean(chance?: number): boolean {
    return Math.random() < (chance ?? 0.5);
  }

  private randomElement<T>(array: T[]): T {
    return array[this.randomIndex(array)];
  }

  private randomIndex<T>(array: T[]): number {
    return Math.floor(Math.random() * array.length);
  }
}
