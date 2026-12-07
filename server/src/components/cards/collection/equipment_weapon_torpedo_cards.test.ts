import { Socket } from 'socket.io';
import { CardType, TurnPhase, Zone } from '../../../shared/config/enums';
import Card from '../card';
import CardStack, { RootCardStack } from '../card_stack';
import { CardProfileConfig } from '../card_profile';
import Match from '../../game_state/match';
import Player from '../../game_state/player';
import { Card555 } from './equipment_weapon_torpedo_cards';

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

describe('Card555 Penetrator-Torpedos', () => {
  let match: Match;
  let player: Player;
  let card: Card555;
  let tributeCard: Card;
  let tributeStack: CardStack;
  let ownHull: CardStack;

  beforeEach(() => {
    match = createMatch();
    player = match.players[0];
    card = new Card555();
    tributeCard = new MockCard(301);
    tributeStack = new RootCardStack(tributeCard, Zone.Hand, player);
    player.hand.push(tributeStack);
    ownHull = new RootCardStack(new MockCard(302, CardType.Hull, { hp: 5, phi: 1 }), Zone.Orbital, player);
    player.cardStacks.push(ownHull);
  });

  describe('onEnterGame', () => {
    test('discards the selected hand card as tribute', () => {
      const cardStack = new RootCardStack(card, Zone.Hand, player);

      card.onEnterGame(player, ownHull, cardStack, [tributeCard.id]);

      expect(player.hand).not.toContain(tributeStack);
      expect(player.discardPile).toContain(tributeCard);
    });

    test('keeps the hand card when no tribute was selected', () => {
      const cardStack = new RootCardStack(card, Zone.Hand, player);

      card.onEnterGame(player, ownHull, cardStack, undefined);

      expect(player.hand).toContain(tributeStack);
      expect(player.discardPile).not.toContain(tributeCard);
    });
  });

  describe('getValidTargets', () => {
    test('requires at least one other hand card to pay the tribute', () => {
      player.hand.push(new RootCardStack(card, Zone.Hand, player));
      expect(card.getValidTargets(player)).toEqual([ownHull]);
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

  describe('hasValidEnterGameOptionalParameters', () => {
    beforeEach(() => {
      player.hand.push(new RootCardStack(card, Zone.Hand, player));
    });

    test('accepts the offered tribute card id', () => {
      expect(card.hasValidEnterGameOptionalParameters(player, [tributeCard.id])).toBe(true);
    });

    test('rejects missing, empty, unknown or too many selections', () => {
      expect(card.hasValidEnterGameOptionalParameters(player, undefined)).toBe(false);
      expect(card.hasValidEnterGameOptionalParameters(player, [])).toBe(false);
      expect(card.hasValidEnterGameOptionalParameters(player, [999])).toBe(false);
      expect(card.hasValidEnterGameOptionalParameters(player, [tributeCard.id, tributeCard.id])).toBe(false);
    });

    test('rejects selections for cards without selectable card options', () => {
      const plainCard = new MockCard(303);
      expect(plainCard.hasValidEnterGameOptionalParameters(player, undefined)).toBe(true);
      expect(plainCard.hasValidEnterGameOptionalParameters(player, [])).toBe(true);
      expect(plainCard.hasValidEnterGameOptionalParameters(player, [tributeCard.id])).toBe(false);
    });
  });
});
