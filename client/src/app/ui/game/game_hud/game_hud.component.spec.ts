import { TestBed } from '@angular/core/testing';
import { ClientState } from '@shared/interfaces/client_state';
import { Subject } from 'rxjs';
import { IMAGE_LOADER } from '../../../services/asset_preloader_service';
import { GameSessionService } from '../../../services/game_session_service';
import { MatchmakingService } from '../../../services/matchmaking_service';
import { NavigationService } from '../../../services/navigation_service';
import { SchedulerService } from '../../../services/scheduler_service';
import { CountdownEvent, MatchmakingEvent, SocketService } from '../../../socket_service';
import { GameHudComponent } from './game_hud.component';

class MockSocketService {
  readonly connect$ = new Subject<void>();
  readonly disconnect$ = new Subject<void>();
  readonly connectError$ = new Subject<void>();
  readonly reconnectFailed$ = new Subject<void>();
  readonly matchmaking$ = new Subject<MatchmakingEvent>();
  readonly onlineCount$ = new Subject<number>();
  readonly state$ = new Subject<ClientState>();
  readonly countdown$ = new Subject<CountdownEvent>();
  connect = jasmine.createSpy('connect');
  disconnect = jasmine.createSpy('disconnect');
  disableReconnection = jasmine.createSpy('disableReconnection');
  emitLogin = jasmine.createSpy('emitLogin');
  emitReady = jasmine.createSpy('emitReady');
  emitSurrender = jasmine.createSpy('emitSurrender');
}

describe('GameHudComponent', () => {
  let session: GameSessionService;
  let matchmaking: MatchmakingService;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [GameHudComponent],
      providers: [
        { provide: SocketService, useValue: new MockSocketService() },
        { provide: NavigationService, useValue: { navigateTo: jasmine.createSpy('navigateTo') } },
        {
          provide: SchedulerService,
          useValue: { schedule: (_d: number, cb: () => void) => (cb(), () => {}) }
        },
        { provide: IMAGE_LOADER, useValue: async () => undefined }
      ]
    }).compileComponents();

    session = TestBed.inject(GameSessionService);
    matchmaking = TestBed.inject(MatchmakingService);
  });

  afterEach(() => {
    matchmaking.stop();
    session.stopSession();
  });

  it('renders all 11 child components', () => {
    const fixture = TestBed.createComponent(GameHudComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelectorAll('app-preloader').length).toBe(1);
    expect(el.querySelectorAll('app-action-pool').length).toBe(2);
    expect(el.querySelectorAll('app-countdown-indicator').length).toBe(2);
    expect(el.querySelectorAll('app-combat-range-indicator').length).toBe(1);
    expect(el.querySelectorAll('app-battle-action-buttons').length).toBe(1);
    expect(el.querySelectorAll('app-continue-button').length).toBe(1);
    expect(el.querySelectorAll('app-exit-button').length).toBe(1);
    expect(el.querySelectorAll('app-prompt').length).toBe(1);
    expect(el.querySelectorAll('app-zoom-card').length).toBe(1);
    expect(el.querySelectorAll('app-game-over-indicator').length).toBe(1);
    expect(el.querySelectorAll('app-connection-lost').length).toBe(1);
  });
});
