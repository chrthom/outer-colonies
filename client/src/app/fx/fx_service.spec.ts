import { TestBed } from '@angular/core/testing';
import { ClientAttack } from '@shared/interfaces/client_state';
import { FxService } from './fx_service';
import { FxRenderer } from './fx_renderer';
import { AssetPreloaderService, IMAGE_LOADER } from '../services/asset_preloader_service';
import { GameSessionService } from '../services/game_session_service';
import { SchedulerService } from '../services/scheduler_service';
import { SocketService } from '../socket_service';
import { makeManualScheduler, makeSocketStub } from '../testing/game_service_stubs';

describe('FxService', () => {
  let service: FxService;
  let session: GameSessionService;
  let renderer: FxRenderer;

  function makeLayers(): { background: CanvasRenderingContext2D; overlay: CanvasRenderingContext2D } {
    return {
      background: document.createElement('canvas').getContext('2d')!,
      overlay: document.createElement('canvas').getContext('2d')!
    };
  }

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        { provide: SocketService, useValue: makeSocketStub() },
        { provide: SchedulerService, useValue: makeManualScheduler() },
        { provide: IMAGE_LOADER, useValue: async () => new Image() }
      ]
    });
    TestBed.inject(AssetPreloaderService); // shared preloader instance
    service = TestBed.inject(FxService);
    session = TestBed.inject(GameSessionService);
  });

  function attach(): void {
    service.attach(makeLayers(), 100, 100, 1);
    renderer = (service as unknown as { renderer?: FxRenderer }).renderer!;
    spyOn(renderer, 'burst');
    spyOn(renderer, 'gameOverBurst');
    spyOn(renderer, 'setGameMode');
  }

  it('is detached initially', () => {
    expect(service.isAttached).toBeFalse();
  });

  it('attaches, starts, and stops the renderer lifecycle', () => {
    attach();
    expect(service.isAttached).toBeTrue();

    service.detach();
    expect(service.isAttached).toBeFalse();
  });

  it('attaches the renderer in game mode while a match session is active', () => {
    session.initMatch({ preloadCardIds: [] });
    service.attach(makeLayers(), 100, 100, 1);
    const current = (service as unknown as { renderer?: FxRenderer }).renderer!;

    expect((current as unknown as { gameMode: boolean }).gameMode).toBeTrue();
  });

  it('switches an attached renderer when the session activates later', () => {
    attach();
    session.initMatch({ preloadCardIds: [] });

    expect(renderer.setGameMode).toHaveBeenCalledWith(true);
  });

  it('forwards attack bursts with stage percentages converted to fractions', () => {
    attach();
    const attack: ClientAttack = {
      sourceRootUUID: 'a',
      sourceSubUUID: 'b',
      targetUUID: 'c',
      pointDefense: 0,
      shield: 1,
      armour: 0,
      damage: 2
    };

    service.burstAt(50, 25, attack);

    expect(renderer.burst).toHaveBeenCalledWith(0.5, 0.25, attack);
  });

  it('plays the game over burst when a result arrives', () => {
    attach();

    (
      session as unknown as { gameOverResultSubject: { next: (r: { won: boolean; sol: number }) => void } }
    ).gameOverResultSubject.next({ won: true, sol: 10 });

    expect(renderer.gameOverBurst).toHaveBeenCalledWith({ won: true, sol: 10 });
  });
});
