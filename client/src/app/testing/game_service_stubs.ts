import { TestBed } from '@angular/core/testing';
import { ClientState, emptyClientState } from '@shared/interfaces/client_state';
import { Subject } from 'rxjs';
import { CountdownEvent, MatchmakingEvent, SocketService } from '../socket_service';
import { SchedulerService } from '../services/scheduler_service';

/**
 * Shared service stubs for renderer-agnostic board and FX specs: a stubbed
 * `SocketService` with typed inbound subjects and outbound spies, and a
 * manually fired `SchedulerService`, so game sequencing runs deterministically
 * in tests without any rendering engine.
 */

/** Stub of `SocketService` with typed inbound subjects and outbound spies. */
export interface SocketStub {
  state$: Subject<ClientState>;
  countdown$: Subject<CountdownEvent>;
  connect$: Subject<void>;
  disconnect$: Subject<void>;
  connectError$: Subject<void>;
  reconnectFailed$: Subject<void>;
  matchmaking$: Subject<MatchmakingEvent>;
  onlineCount$: Subject<number>;
  disableReconnection: jasmine.Spy;
  disconnect: jasmine.Spy;
  connect: jasmine.Spy;
  emitLogin: jasmine.Spy;
  emitStartBotGame: jasmine.Spy;
  emitReady: jasmine.Spy;
  emitHandcard: jasmine.Spy;
  emitDiscard: jasmine.Spy;
  emitAttack: jasmine.Spy;
  emitRetract: jasmine.Spy;
  emitSurrender: jasmine.Spy;
}

/** Creates a stub of `SocketService` with typed inbound subjects and outbound spies. */
export function makeSocketStub(): SocketStub {
  return {
    state$: new Subject<ClientState>(),
    countdown$: new Subject<CountdownEvent>(),
    connect$: new Subject<void>(),
    disconnect$: new Subject<void>(),
    connectError$: new Subject<void>(),
    reconnectFailed$: new Subject<void>(),
    matchmaking$: new Subject<MatchmakingEvent>(),
    onlineCount$: new Subject<number>(),
    disableReconnection: jasmine.createSpy('socketService.disableReconnection'),
    disconnect: jasmine.createSpy('socketService.disconnect'),
    connect: jasmine.createSpy('socketService.connect'),
    emitLogin: jasmine.createSpy('socketService.emitLogin'),
    emitStartBotGame: jasmine.createSpy('socketService.emitStartBotGame'),
    emitReady: jasmine.createSpy('socketService.emitReady'),
    emitHandcard: jasmine.createSpy('socketService.emitHandcard'),
    emitDiscard: jasmine.createSpy('socketService.emitDiscard'),
    emitAttack: jasmine.createSpy('socketService.emitAttack'),
    emitRetract: jasmine.createSpy('socketService.emitRetract'),
    emitSurrender: jasmine.createSpy('socketService.emitSurrender')
  };
}

/** A manually fired scheduler: queued callbacks are only run by the spec. */
export interface ManualScheduler extends SchedulerService {
  /** Queued (delay, callback) pairs in firing order. */
  readonly queued: Array<{ delayMs: number; callback: () => void }>;
  /** Runs all queued callbacks older than `elapsedMs` have waited long enough, repeatedly. */
  fire(elapsedMs: number): void;
}

/** Creates a `SchedulerService` whose timers only fire when the spec calls `fire()`. */
export function makeManualScheduler(): ManualScheduler {
  const queued: Array<{ delayMs: number; callback: () => void; createdAt: number }> = [];
  let now = 0;
  const scheduler = {
    queued,
    schedule: (delayMs: number, callback: () => void) => {
      const entry = { delayMs, callback, createdAt: now };
      queued.push(entry);
      return () => {
        const index = queued.indexOf(entry);
        if (index >= 0) queued.splice(index, 1);
      };
    },
    fire: (elapsedMs: number) => {
      now += elapsedMs;
      // Timers may enqueue new timers, so loop until no due callback remains.
      let fired = true;
      while (fired) {
        fired = false;
        for (let i = 0; i < queued.length; i++) {
          if (now - queued[i].createdAt >= queued[i].delayMs) {
            const entry = queued.splice(i, 1)[0];
            entry.callback();
            fired = true;
            break;
          }
        }
      }
    }
  } as ManualScheduler;
  return scheduler;
}

/** Deep copy of the empty client state so no spec can corrupt the shared constant. */
export function makeState(overrides: Partial<ClientState> = {}): ClientState {
  return structuredClone({ ...emptyClientState, ...overrides });
}
