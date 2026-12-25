import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { MatchmakingEvent, SocketService } from '../../../socket_service';
import { MatchmakingService } from '../../../services/matchmaking_service';
import { BotButtonComponent } from './bot_button.component';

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

describe('BotButtonComponent', () => {
  let socket: MockSocketService;
  let matchmaking: MatchmakingService;

  beforeEach(async () => {
    socket = new MockSocketService();
    await TestBed.configureTestingModule({
      imports: [BotButtonComponent],
      providers: [{ provide: SocketService, useValue: socket }]
    }).compileComponents();
    matchmaking = TestBed.inject(MatchmakingService);
  });

  afterEach(() => {
    matchmaking.stop();
  });

  it('renders the bot button label and starts a bot game on click', () => {
    const fixture = TestBed.createComponent(BotButtonComponent);
    fixture.detectChanges();
    matchmaking.start('?token=t1');

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.bot-button')?.textContent?.trim()).toBe('Gegen Bot spielen');

    (el.querySelector('.bot-button') as HTMLButtonElement).click();
    fixture.detectChanges();

    expect(socket.emitStartBotGame).toHaveBeenCalledTimes(1);
    expect(matchmaking.statusText).toBe('Starte Bot-Spiel...');
  });
});
