import Phaser from 'phaser';
import { layoutConfig } from '../../config/layout';
import Matchmaking from '../../scenes/matchmaking';
import { makeAddStub } from '../../testing/phaser_stubs';
import BotButton from './bot_button';

function makeMatchmakingScene(): { scene: Matchmaking; startBotGame: jasmine.Spy } {
  const scene = new Matchmaking();
  scene.add = makeAddStub() as unknown as Phaser.GameObjects.GameObjectFactory;
  const startBotGame = jasmine.createSpy('startBotGame');
  scene.startBotGame = startBotGame;
  return { scene, startBotGame };
}

describe('BotButton on the matchmaking scene', () => {
  it('renders as an icon button under the exit button and starts a bot game on left-click', () => {
    const { scene, startBotGame } = makeMatchmakingScene();

    const button = new BotButton(scene);
    const internals = button as unknown as {
      image: { on: jasmine.Spy };
      text: { on: jasmine.Spy };
    };

    expect(scene.add.image).toHaveBeenCalledWith(
      layoutConfig.game.ui.botButton.x,
      layoutConfig.game.ui.botButton.y,
      'icon_bot'
    );
    expect((scene.add.text as jasmine.Spy).calls.mostRecent().args[2]).toBe('Gegen Bot spielen');
    expect(layoutConfig.game.ui.botButton.y).toBeGreaterThan(layoutConfig.game.ui.exitButton.y);

    [internals.image, internals.text].forEach(stub => {
      startBotGame.calls.reset();
      const pointerDownHandler = stub.on.calls.allArgs().find(args => args[0] == 'pointerdown')![1];
      pointerDownHandler({ leftButtonDown: () => false } as unknown as Phaser.Input.Pointer);
      expect(startBotGame).not.toHaveBeenCalled();

      pointerDownHandler({ leftButtonDown: () => true } as unknown as Phaser.Input.Pointer);
      expect(startBotGame).toHaveBeenCalledTimes(1);
    });
  });
});
