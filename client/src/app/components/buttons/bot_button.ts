import type Matchmaking from '../../scenes/matchmaking';
import { layoutConfig } from '../../config/layout';
import { BaseButton } from './base_button';

/**
 * Icon button in the matchmaking scene which starts a singleplayer game
 * against the AI-controlled bot. Sits directly under the exit button and
 * shares its icon button style; the `bot` icon asset is provided manually.
 */
export default class BotButton extends BaseButton {
  constructor(scene: Matchmaking) {
    super(
      scene,
      layoutConfig.game.ui.botButton.x,
      layoutConfig.game.ui.botButton.y,
      'bot',
      'Gegen Bot spielen'
    );
  }

  protected onClickAction() {
    (this.scene as Matchmaking).startBotGame();
  }
}
