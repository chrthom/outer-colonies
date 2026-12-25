import { Component, inject } from '@angular/core';
import { AssetPreloaderService } from '../../../services/asset_preloader_service';
import { MatchmakingService } from '../../../services/matchmaking_service';

/**
 * Icon button in the matchmaking overlay which starts a singleplayer game
 * against the AI-controlled bot. Sits directly under the exit button and
 * shares its icon button style.
 */
@Component({
  selector: 'app-bot-button',
  templateUrl: './bot_button.component.html',
  styleUrl: './bot_button.component.scss'
})
export class BotButtonComponent {
  private readonly matchmakingService = inject(MatchmakingService);
  private readonly assetPreloader = inject(AssetPreloaderService);

  readonly iconUrl = this.assetPreloader.getIconUrl('bot');

  /** Handles clicking the bot button and requests a bot match. */
  onClick(): void {
    this.matchmakingService.startBotGame();
  }
}
