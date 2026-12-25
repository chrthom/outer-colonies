import { Socket } from 'socket.io';
import { CardType, TacticDiscipline, TurnPhase, Zone } from '../../../shared/config/enums';
import Card from '../card';
import CardStack, { RootCardStack } from '../card_stack';
import { CardProfileConfig } from '../card_profile';
import Match from '../../game_state/match';
import Player from '../../game_state/player';
import { Card525, Card526 } from './tactic_science_cards';

class MockCard extends Card {
  constructor(id: number, type: CardType = CardType.Hull, profile: CardProfileConfig = {}) {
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
      user: { userId: playerNo, username: `Player ${playerNo}` },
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

describe('Card525 Heureka!', () => {
  let match: Match;
  let player: Player;
  let card: Card525;
  let handCards: Card[];

  beforeEach(() => {
    match = createMatch();
    player = match.players[0];
    card = new Card525();
    handCards = [new MockCard(201), new MockCard(202), new MockCard(203)];
    handCards.forEach(c => player.hand.push(new RootCardStack(c, Zone.Hand, player)));
    player.deck = [1, 2, 3, 4, 5, 6].map(i => new MockCard(300 + i));
  });

  describe('onEnterGame', () => {
    test('shuffles all hand cards into the deck instead of discarding them', () => {
      // Stub the shuffle so the former hand cards stay observable at the deck's end
      jest.spyOn(player, 'shuffleDeck').mockImplementation(() => {});

      card.onEnterGame(player);

      handCards.forEach(c => expect(player.deck).toContain(c));
      expect(player.discardPile).toEqual([]);
    });

    test('draws 5 cards after the hand was shuffled into the deck', () => {
      jest.spyOn(player, 'shuffleDeck').mockImplementation(() => {});

      card.onEnterGame(player);

      expect(player.hand).toHaveLength(5); // 3 hand cards - 3 + 5 drawn
      expect(player.deck).toHaveLength(4); // 6 deck cards + 3 hand cards - 5 drawn
      expect(player.hand.map(cs => cs.card)).not.toContain(handCards[0]);
    });

    test('can draw back the former hand cards shuffled into the deck', () => {
      jest.spyOn(player, 'shuffleDeck').mockImplementation(() => {});
      player.deck = [new MockCard(401), new MockCard(402), new MockCard(403)];

      card.onEnterGame(player);

      // With the shuffle stubbed, the draw takes the 3 remaining deck cards
      // and then 2 of the former hand cards appended at the deck's end
      expect(player.hand).toHaveLength(5);
      expect(player.deck).toEqual([handCards[2]]);
      expect(player.hand.map(cs => cs.card)).toContain(handCards[0]);
      expect(player.hand.map(cs => cs.card)).toContain(handCards[1]);
    });
  });

  describe('getValidTargets', () => {
    test('returns only the colony card stack', () => {
      expect(card.getValidTargets(player)).toEqual([player.colonyCardStack]);
    });
  });
});

describe('Card526 Forschungsexpedition', () => {
  let match: Match;
  let player: Player;
  let card: Card526;
  let tributeCard: Card;
  let tributeStack: CardStack;

  beforeEach(() => {
    match = createMatch();
    player = match.players[0];
    card = new Card526();
    tributeCard = new MockCard(301);
    tributeStack = new RootCardStack(tributeCard, Zone.Hand, player);
    player.hand.push(tributeStack);
    player.deck = [new MockCard(1), new MockCard(2), new MockCard(3), new MockCard(4)];
  });

  describe('onEnterGame', () => {
    test('discards the selected hand card as tribute', () => {
      card.onEnterGame(player, player.colonyCardStack, player.colonyCardStack, [tributeCard.id]);

      expect(player.hand).not.toContain(tributeStack);
      expect(player.discardPile).toContain(tributeCard);
    });

    test('draws 3 cards and grants the science action after the tribute is paid', () => {
      const actionPoolSizeBefore = player.actionPool.pool.length;

      card.onEnterGame(player, player.colonyCardStack, player.colonyCardStack, [tributeCard.id]);

      expect(player.hand).toHaveLength(3); // 1 tribute card discarded, 3 cards drawn
      expect(player.deck).toHaveLength(1);
      expect(player.actionPool.pool).toHaveLength(actionPoolSizeBefore + 1);
      expect(player.actionPool.pool.map(a => a.toString())).toContain(TacticDiscipline.Science);
    });

    test('does not draw cards or grant an action when no tribute was selected', () => {
      const actionPoolSizeBefore = player.actionPool.pool.length;

      card.onEnterGame(player, player.colonyCardStack, player.colonyCardStack, undefined);

      expect(player.hand).toHaveLength(1);
      expect(player.deck).toHaveLength(4);
      expect(player.actionPool.pool).toHaveLength(actionPoolSizeBefore);
      expect(player.discardPile).not.toContain(tributeCard);
    });
  });

  describe('getValidTargets', () => {
    test('requires at least one other hand card to pay the tribute', () => {
      player.hand.push(new RootCardStack(card, Zone.Hand, player));
      expect(card.getValidTargets(player)).toEqual([player.colonyCardStack]);
      player.hand = [];
      expect(card.getValidTargets(player)).toEqual([]);
    });
  });

  describe('onEnterGameSelectableCardOptions', () => {
    test('offers all hand cards except itself', () => {
      const ownStack = new RootCardStack(card, Zone.Hand, player);
      player.hand.push(ownStack);

      expect(card.onEnterGameSelectableCardOptions(player)).toEqual([tributeCard.id]);
      expect(card.onEnterGameNumberOfSelectableCardOptions()).toBe(1);
    });
  });
});
