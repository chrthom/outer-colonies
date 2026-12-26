import { ComponentFixture, TestBed } from '@angular/core/testing';
import ClientGameParams from '@shared/interfaces/client_game_params';
import { AppComponent } from './app.component';
import { IMAGE_LOADER } from './services/asset_preloader_service';
import { GameInteractionService } from './services/game_interaction_service';
import { GameSessionService } from './services/game_session_service';
import { MatchmakingService } from './services/matchmaking_service';
import { SchedulerService } from './services/scheduler_service';
import { SocketService } from './socket_service';
import {
  makeManualScheduler,
  makeSocketStub,
  ManualScheduler,
  SocketStub
} from './testing/game_service_stubs';

/** Emits on a private subject via a structural cast, mirroring the spec style of the former scene specs. */
function emitPrivate<T>(service: unknown, subjectName: string, value?: T): void {
  (service as unknown as Record<string, { next: (v: T) => void }>)[subjectName].next(value as T);
}

describe('AppComponent', () => {
  let fixture: ComponentFixture<AppComponent>;
  let socket: SocketStub;
  let scheduler: ManualScheduler;

  beforeEach(() => {
    socket = makeSocketStub();
    scheduler = makeManualScheduler();
    TestBed.configureTestingModule({
      imports: [AppComponent],
      providers: [
        { provide: SocketService, useValue: socket },
        { provide: SchedulerService, useValue: scheduler },
        { provide: IMAGE_LOADER, useValue: async () => new Image() }
      ]
    });
    fixture = TestBed.createComponent(AppComponent);
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
  });

  afterEach(() => {
    document.body.removeChild(fixture.nativeElement);
  });

  it('starts matchmaking on boot', () => {
    const matchmaking = TestBed.inject(MatchmakingService);

    expect(matchmaking.active).toBeTrue();
    expect(socket.connect).toHaveBeenCalled();
  });

  it('initializes the game session when a match starts', () => {
    const matchmaking = TestBed.inject(MatchmakingService);
    const session = TestBed.inject(GameSessionService);
    const gameParams: ClientGameParams = { preloadCardIds: [100, 42] };

    emitPrivate<ClientGameParams>(matchmaking, 'matchStartSubject', gameParams);
    fixture.detectChanges();

    expect(matchmaking.active).toBeFalse();
    expect(session.gameParams).toEqual(gameParams);
    expect(session.active).toBeTrue();
  });

  it('returns to matchmaking when the player leaves after game over', () => {
    const matchmaking = TestBed.inject(MatchmakingService);
    const session = TestBed.inject(GameSessionService);
    const interaction = TestBed.inject(GameInteractionService);
    session.initMatch({ preloadCardIds: [] });

    emitPrivate(interaction, 'returnToMatchmakingSubject');
    fixture.detectChanges();

    expect(session.active).toBeFalse();
    expect(matchmaking.active).toBeTrue();
    expect(socket.disconnect).toHaveBeenCalled();
  });
});
