import { Socket } from 'socket.io';
import { CardType, GameResultType, TurnPhase, Zone } from '../../../shared/config/enums';
import Card from '../card';
import CardStack, { RootCardStack } from '../card_stack';
import { CardProfileConfig } from '../card_profile';
import Match from '../../game_state/match';
import Player from '../../game_state/player';
import { Card222, Card437 } from './tactic_economy_cards';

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

describe('Card437 Kopfgeld', () => {
  let match: Match;
  let player: Player;
  let opponent: Player;
  let card: Card437;
  let opponentShip: CardStack;

  beforeEach(() => {
    match = createMatch();
    player = match.players[0];
    opponent = match.players[1];
    card = new Card437();
    player.deck = [1, 2, 3, 4, 5, 6].map(i => new MockCard(200 + i));
    opponentShip = new RootCardStack(new MockCard(1, CardType.Hull, { hp: 3 }), Zone.Orbital, opponent);
    opponent.cardStacks.push(opponentShip);
  });

  test('targets only opponent hull card stacks, including stations', () => {
    const ownShip = new RootCardStack(new MockCard(2, CardType.Hull), Zone.Orbital, player);
    const opponentStation = new RootCardStack(new MockCard(3, CardType.Hull), Zone.Colony, opponent);
    player.cardStacks.push(ownShip);
    opponent.cardStacks.push(opponentStation);

    expect(card.getValidTargets(player)).toEqual([opponentShip, opponentStation]);
  });

  describe('played on an opponent ship', () => {
    let kopfgeldStack: CardStack;

    beforeEach(() => {
      kopfgeldStack = new RootCardStack(card, Zone.Hand, player);
      player.hand.push(kopfgeldStack);
      player.playHandCard(kopfgeldStack, opponentShip);
    });

    test('attaches to the targeted ship and stays owned by the playing player', () => {
      expect(opponentShip.attachedCardStacks).toContain(kopfgeldStack);
      expect(kopfgeldStack.owner).toBe(player);
    });

    test('draws 4 cards for the playing player when the ship is destroyed', () => {
      opponentShip.damage = 3;
      const handSizeBefore = player.hand.length;

      match.removeDestroyedCardStacks();

      expect(player.hand).toHaveLength(handSizeBefore + 4);
      expect(player.deck).toHaveLength(2);
    });

    test('keeps the destruction result when the bounty draw depletes the deck in the same battle as the colony destruction', () => {
      jest.spyOn(match.gameResult, 'persistEarnings').mockResolvedValue(undefined);
      player.deck = [new MockCard(301), new MockCard(302)];
      const colony = opponent.colonyCardStack;
      colony.damage = colony.profile.hp;
      opponentShip.damage = 3;
      const handSizeBefore = player.hand.length;

      match.removeDestroyedCardStacks();

      expect(match.gameResult.gameOver).toBe(true);
      expect(match.gameResult.type).toBe(GameResultType.Destruction);
      expect(match.gameResult.winnerNo).toBe(player.no);
      expect(match.gameResult.persistEarnings).toHaveBeenCalledTimes(2);
      expect(player.hand).toHaveLength(handSizeBefore + 2); // partial bounty from the depleted deck
      expect(player.deck).toHaveLength(0);
    });

    test('returns to the playing player discard pile when the ship is destroyed', () => {
      opponentShip.damage = 3;

      match.removeDestroyedCardStacks();

      expect(player.discardPile).toContain(card);
      expect(opponent.discardPile).not.toContain(card);
      expect(opponent.discardPile).toContain(opponentShip.card);
    });

    test('is discarded to the playing player pile without bounty when the ship is retracted', () => {
      opponentShip.retract();

      expect(player.discardPile).toContain(card);
      expect(opponent.discardPile).not.toContain(card);
      expect(opponent.hand.map(cs => cs.card)).toContain(opponentShip.card);
      expect(player.hand).toHaveLength(0);
    });
  });
});

describe('Card222 Wracks plündern', () => {
  let match: Match;
  let player: Player;
  let card: Card222;
  let hullCard1: Card;
  let hullCard2: Card;
  let equipmentCard: Card;

  beforeEach(() => {
    match = createMatch();
    player = match.players[0];
    card = new Card222();
    hullCard1 = new MockCard(201);
    hullCard2 = new MockCard(202);
    equipmentCard = new MockCard(203, CardType.Equipment);
    player.discardPile = [hullCard1, equipmentCard, hullCard2];
    player.deck = [new MockCard(1), new MockCard(2), new MockCard(3)];
  });

  describe('onEnterGame', () => {
    test('restores the selected hull cards from the discard pile into the deck', () => {
      // Stub the shuffle so the draw deterministically takes the top deck card
      // and both restored cards stay observable in the deck
      jest.spyOn(player, 'shuffleDeck').mockImplementation(() => {});

      card.onEnterGame(player, player.colonyCardStack, player.colonyCardStack, [hullCard1.id, hullCard2.id]);

      expect(player.deck).toContain(hullCard1);
      expect(player.deck).toContain(hullCard2);
      expect(player.discardPile).toEqual([equipmentCard]);
    });

    test('draws exactly one card after the selected cards were shuffled into the deck', () => {
      const handSizeBefore = player.hand.length;

      card.onEnterGame(player, player.colonyCardStack, player.colonyCardStack, [hullCard1.id, hullCard2.id]);

      expect(player.hand).toHaveLength(handSizeBefore + 1);
      expect(player.deck).toHaveLength(4); // 3 deck cards + 2 restored - 1 drawn
    });

    test('still draws a card when no cards were selected', () => {
      const handSizeBefore = player.hand.length;

      card.onEnterGame(player, player.colonyCardStack, player.colonyCardStack, undefined);

      expect(player.hand).toHaveLength(handSizeBefore + 1);
      expect(player.deck).toHaveLength(2);
      expect(player.discardPile).toHaveLength(3);
    });
  });

  describe('getValidTargets', () => {
    test('returns only the colony card stack if the discard pile contains a hull card', () => {
      expect(card.getValidTargets(player)).toEqual([player.colonyCardStack]);
    });

    test('returns no targets if the discard pile contains no hull card', () => {
      player.discardPile = [equipmentCard];

      expect(card.getValidTargets(player)).toEqual([]);
    });
  });

  describe('onEnterGameSelectableCardOptions', () => {
    test('offers only the hull cards of the discard pile', () => {
      expect(card.onEnterGameSelectableCardOptions(player)).toEqual([hullCard1.id, hullCard2.id]);
    });

    test('allows up to 3 selected hull cards', () => {
      const hullCard3 = new MockCard(204);
      player.discardPile = [hullCard1, hullCard2, hullCard3, equipmentCard];

      expect(card.onEnterGameNumberOfSelectableCardOptions(player)).toBe(3);
    });
  });
});
