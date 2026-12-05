import { Component, inject } from '@angular/core';
import { MatchmakingService } from '../services/matchmaking_service';

/**
 * Text button in the matchmaking overlay which starts a singleplayer game
 * against the AI-controlled bot.
 */
@Component({
  selector: 'app-bot-button',
  templateUrl: './bot_button.component.html',
  styleUrl: './bot_button.component.scss'
})
export class BotButtonComponent {
  private readonly matchmakingService = inject(MatchmakingService);

  /** Handles clicking the bot button and requests a bot match. */
  onClick(): void {
    this.matchmakingService.startBotGame();
  }
}
