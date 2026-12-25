import { Socket } from 'socket.io';
import { BattleType, CardType, TurnPhase, Zone } from '../../../shared/config/enums';
import Card from '../card';
import CardStack, { RootCardStack } from '../card_stack';
import { CardProfileConfig } from '../card_profile';
import Battle from '../../game_state/battle';
import Match from '../../game_state/match';
import Player from '../../game_state/player';
import { Card532, Card533 } from './tactic_military_cards';

class MockCard extends Card {
  constructor(id: number, type: CardType = CardType.Equipment, profile: CardProfileConfig = {}) {
    super(id, `Mock ${id}`, type, 1, profile);
  }
  getValidTargets(): CardStack[] {
    return [];
  }
  onEnterGame() {}
  onLeaveGame() {}
  onStartTurn() {}
  onEndTurn() {}
}

const createSocket = (playerNo: number): Socket =>
  ({
    id: `socket-${playerNo}`,
    join: jest.fn(),
    data: {
      user: { username: `Player ${playerNo}` },
      activeDeck: [0, 1, 2, 3].map(i => new MockCard(100 * playerNo + i))
    }
  }) as unknown as Socket;

const createMatch = (): Match => {
  const match = new Match('test-room', createSocket(0), createSocket(1));
  match.activePlayerNo = 0;
  match.pendingActionPlayerNo = 0;
  match.turnPhase = TurnPhase.Build;
  return match;
};

describe.each([
  ['Card532 Angriffsdrohnengeschwader', () => new Card532()],
  ['Card533 Kamikaze-Drohnengeschwader', () => new Card533()]
])('%s', (cardName, createCard) => {
  let match: Match;
  let player: Player;

  beforeEach(() => {
    match = createMatch();
    player = match.players[0];
  });

  test('has attack profile range 1', () => {
    expect(createCard().attackProfile?.range).toBe(1);
  });

  describe('getValidTargets', () => {
    test('returns only opponent ships in the battle at battle range 1', () => {
      match.battle = new Battle(BattleType.Raid, 0);
      const opponentShip = new RootCardStack(
        new MockCard(101, CardType.Hull),
        Zone.Neutral,
        match.players[1]
      );
      match.battle.ships[1] = [opponentShip];
      match.battle.range = 1;

      expect(createCard().getValidTargets(player)).toEqual([opponentShip]);
    });

    test('returns no targets at a battle range greater than 1', () => {
      match.battle = new Battle(BattleType.Raid, 0);
      const opponentShip = new RootCardStack(
        new MockCard(101, CardType.Hull),
        Zone.Neutral,
        match.players[1]
      );
      match.battle.ships[1] = [opponentShip];
      match.battle.range = 2;

      expect(createCard().getValidTargets(player)).toEqual([]);
    });
  });
});
