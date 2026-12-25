import { AsyncPipe } from '@angular/common';
import { Component, OnDestroy, OnInit, inject } from '@angular/core';
import { Subscription } from 'rxjs';
import { environment } from 'src/environments/environment';
import { BoardComponent } from './board/board.component';
import { FxCanvasComponent } from './fx/fx_canvas.component';
import { AssetPreloaderService } from './services/asset_preloader_service';
import { GameInteractionService } from './services/game_interaction_service';
import { GameSessionService } from './services/game_session_service';
import { MatchmakingService } from './services/matchmaking_service';
import { SocketService } from './socket_service';
import { GameHudComponent } from './ui/game/game_hud/game_hud.component';
import { MatchmakingOverlayComponent } from './ui/matchmaking/matchmaking_overlay/matchmaking_overlay.component';
import { OptionPickerComponent } from './ui/game/option_picker/option_picker.component';

/**
 * Application shell: a fixed 16:9 stage that renders the non-interactive
 * Canvas 2D space background, the Angular HTML/CSS 3D card board during an
 * active match, and the Angular HUD and modal overlays on top. Matchmaking
 * starts on boot; a matched game initializes the session service, which the
 * board and HUD render from.
 */
@Component({
  selector: 'app-root',
  imports: [
    AsyncPipe,
    FxCanvasComponent,
    BoardComponent,
    MatchmakingOverlayComponent,
    GameHudComponent,
    OptionPickerComponent
  ],
  templateUrl: './app.component.html',
  styleUrls: ['./app.component.scss']
})
export class AppComponent implements OnInit, OnDestroy {
  private readonly subscriptions = new Subscription();
  private readonly socketService = inject(SocketService);
  private readonly matchmakingService = inject(MatchmakingService);
  private readonly gameSessionService = inject(GameSessionService);
  private readonly gameInteractionService = inject(GameInteractionService);

  readonly matchmakingActive$ = this.matchmakingService.active$;
  readonly gameActive$ = this.gameSessionService.active$;

  constructor() {
    if (environment.stage !== 'production') {
      console.log(`Outer Colonies client started on stage ${environment.stage}`);
    }
  }

  ngOnInit(): void {
    this.matchmakingService.start();
    this.subscriptions.add(
      this.matchmakingService.matchStart$.subscribe(gameParams => {
        this.matchmakingService.stop();
        this.gameSessionService.initMatch(gameParams);
        this.gameInteractionService.reset();
      })
    );
    this.subscriptions.add(
      this.gameInteractionService.returnToMatchmaking$.subscribe(() => {
        this.gameSessionService.leaveMatch();
        this.gameInteractionService.reset();
        this.matchmakingService.start();
      })
    );
  }

  ngOnDestroy(): void {
    this.subscriptions.unsubscribe();
    this.matchmakingService.stop();
    this.gameSessionService.stopSession();
    this.gameInteractionService.reset();
    this.socketService.disconnect();
  }
}
