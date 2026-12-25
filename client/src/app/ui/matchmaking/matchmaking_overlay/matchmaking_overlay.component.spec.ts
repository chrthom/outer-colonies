import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { IMAGE_LOADER } from '../../../services/asset_preloader_service';
import { GameSessionService } from '../../../services/game_session_service';
import { MatchmakingService } from '../../../services/matchmaking_service';
import { NavigationService } from '../../../services/navigation_service';
import { SchedulerService } from '../../../services/scheduler_service';
import { MatchmakingEvent, SocketService } from '../../../socket_service';
import { MatchmakingOverlayComponent } from './matchmaking_overlay.component';

class MockSocketService {
  readonly connect$ = new Subject<void>();
  readonly disconnect$ = new Subject<void>();
  readonly connectError$ = new Subject<void>();
  readonly reconnectFailed$ = new Subject<void>();
  readonly matchmaking$ = new Subject<MatchmakingEvent>();
  readonly onlineCount$ = new Subject<number>();
  connect = jasmine.createSpy('connect');
  disconnect = jasmine.createSpy('disconnect');
  emitLogin = jasmine.createSpy('emitLogin');
  emitStartBotGame = jasmine.createSpy('emitStartBotGame');
}

describe('MatchmakingOverlayComponent', () => {
  let matchmaking: MatchmakingService;
  let session: GameSessionService;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [MatchmakingOverlayComponent],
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

    matchmaking = TestBed.inject(MatchmakingService);
    session = TestBed.inject(GameSessionService);
  });

  afterEach(() => {
    matchmaking.stop();
    session.stopSession();
  });

  it('renders all 5 child components', () => {
    const fixture = TestBed.createComponent(MatchmakingOverlayComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelectorAll('app-loading-status').length).toBe(1);
    expect(el.querySelectorAll('app-exit-button').length).toBe(1);
    expect(el.querySelectorAll('app-online-indicator').length).toBe(1);
    expect(el.querySelectorAll('app-version-indicator').length).toBe(1);
    expect(el.querySelectorAll('app-bot-button').length).toBe(1);
  });
});
