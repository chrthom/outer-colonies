import { Server, Socket } from 'socket.io';
import { gameCron, gameSocketListeners, verifyReadyConditions } from './game';
import { allActiveMatches, registerMatch, unregisterMatch } from './match_registry';
import Battle from './game_state/battle';
import Match from './game_state/match';
import Player from './game_state/player';
import { InterventionAttack } from './game_state/intervention';
import CardStack, { AttachmentCardStack, RootCardStack } from './cards/card_stack';
import { CardProfileConfig } from './cards/card_profile';
import { CardAction } from './cards/action_pool';
import EquipmentCard from './cards/types/equipment_card';
import HullCard, { toHullMultipart } from './cards/types/hull_card';
import TacticCard from './cards/types/tactic_card';
import { Card555 } from './cards/collection/equipment_weapon_torpedo_cards';
import { ClientState } from '../shared/interfaces/client_state';
import { constants } from '../shared/config/constants';
import { rules } from '../shared/config/rules';
import {
  BattleType,
  CardType,
  GameResultType,
  InterventionType,
  MsgTypeInbound,
  MsgTypeOutbound,
  TacticDiscipline,
  TurnPhase,
  Zone
} from '../shared/config/enums';

class MockHullCard extends HullCard {
  constructor(id: number, profile: CardProfileConfig = {}) {
    super(id, `Hull ${id}`, 1, toHullMultipart(1, false, id), profile);
  }
}

class MockWeaponCard extends EquipmentCard {
  constructor(id: number, damage: number) {
    super(id, `Weapon ${id}`, 1, {}, { range: 1, damage, pointDefense: 0, shield: 0, armour: 0 });
  }
}

/**
 * Tactic card which can only be played as attack intervention once the attacked
 * target has taken damage. It therefore becomes playable mid-way through an
 * attack with all weapons, exactly when the first weapon has dealt damage.
 */
class DamagedTargetReactionCard extends TacticCard {
  constructor() {
    super(9902, 'Damaged Target Reaction (Test)', 1, TacticDiscipline.Military);
  }
  onEnterGame(player: Player, target: CardStack) {
    this.onEnterGameAttackIntervention(player, target);
  }
  getValidTargets(player: Player): CardStack[] {
    return this.getValidTargetsInterventionAttack(player, i => i.target.damage > 0);
  }
  protected override get interventionType(): InterventionType | undefined {
    return InterventionType.Attack;
  }
}

interface SocketMock {
  socket: Socket;
  on: jest.Mock;
  emit: jest.Mock;
}

const createSocketMock = (playerNo: number): SocketMock => {
  const on = jest.fn();
  const emit = jest.fn();
  const socket = {
    id: `socket-${playerNo}`,
    join: jest.fn(),
    on,
    emit,
    data: { user: { userId: playerNo + 1, username: `Player ${playerNo}` }, activeDeck: [] }
  };
  return { socket: socket as unknown as Socket, on, emit };
};

const createIoMock = (sockets: Socket[]): Server =>
  ({
    sockets: { sockets: { get: (id: string) => sockets.find(s => s.id == id) } }
  }) as unknown as Server;

const createCombatMatch = (): { match: Match; socketMocks: [SocketMock, SocketMock] } => {
  const socketMocks: [SocketMock, SocketMock] = [createSocketMock(0), createSocketMock(1)];
  const match = new Match('test-room', socketMocks[0].socket, socketMocks[1].socket);
  match.activePlayerNo = 0;
  match.pendingActionPlayerNo = 0;
  match.turnPhase = TurnPhase.Combat;
  match.battle = new Battle(BattleType.Raid, 0);
  match.battle.range = 1;
  return { match, socketMocks };
};

const createAttackerShip = (player: Player, weaponDamages: number[]): CardStack[] => {
  const ship = new RootCardStack(new MockHullCard(1), Zone.Neutral, player);
  const weapons = weaponDamages.map(
    (damage, i) => new AttachmentCardStack(new MockWeaponCard(100 + i, damage), ship)
  );
  weapons.forEach(weapon => ship.attach(weapon));
  player.cardStacks.push(ship);
  return weapons;
};

const createDefenderShip = (player: Player): CardStack => {
  const ship = new RootCardStack(new MockHullCard(2), Zone.Orbital, player);
  player.cardStacks.push(ship);
  return ship;
};

const getAttackHandler = (io: Server, socketMock: SocketMock): ((...args: unknown[]) => void) => {
  gameSocketListeners(io, socketMock.socket);
  const registration = socketMock.on.mock.calls.find(([event]) => event == MsgTypeInbound.Attack);
  if (!registration) throw new Error('Attack handler was not registered');
  return registration[1];
};

const getEmittedState = (socketMock: SocketMock): ClientState => {
  const emission = socketMock.emit.mock.calls.find(([event]) => event == MsgTypeOutbound.State);
  if (!emission) throw new Error('No state was emitted');
  return emission[1];
};

describe('MsgTypeInbound.Attack with all weapons', () => {
  let match: Match;
  let socketMocks: [SocketMock, SocketMock];
  let weapons: CardStack[];
  let defenderShip: CardStack;
  let attackWithAllWeapons: (...args: unknown[]) => void;

  const setupBattle = (weaponDamages: number[]): void => {
    ({ match, socketMocks } = createCombatMatch());
    weapons = createAttackerShip(match.players[0], weaponDamages);
    defenderShip = createDefenderShip(match.players[1]);
    match.battle.ships[0] = [weapons[0].rootCardStack];
    match.battle.ships[1] = [defenderShip];
    match.reactivateAllCardStacks();
    attackWithAllWeapons = getAttackHandler(createIoMock(socketMocks.map(sm => sm.socket)), socketMocks[0]);
  };

  test('accumulates the attack results of all weapons against a single target', () => {
    setupBattle([3, 4]);

    attackWithAllWeapons(constants.attackAllID, constants.attackAllID, defenderShip.uuid);

    const state = getEmittedState(socketMocks[0]);
    expect(state.battle.recentAttack).toEqual({
      sourceRootUUID: weapons[0].rootCardStack.uuid,
      sourceSubUUID: weapons[0].uuid,
      targetUUID: defenderShip.uuid,
      pointDefense: 0,
      shield: 0,
      armour: 0,
      damage: 7
    });
    expect(defenderShip.damage).toBe(7);
    expect(weapons.map(w => w.attackAvailable)).toEqual([false, false]);
    expect(match.intervention).toBeUndefined();
  });

  test('reports only the attacks performed before a pending intervention without double-counting', () => {
    setupBattle([3, 4]);
    const defender = match.players[1];
    defender.hand.push(new RootCardStack(new DamagedTargetReactionCard(), Zone.Hand, defender));

    attackWithAllWeapons(constants.attackAllID, constants.attackAllID, defenderShip.uuid);

    // The first weapon attacked before the defender's reaction card became
    // playable, the second weapon's attack is deferred by the intervention
    const state = getEmittedState(socketMocks[0]);
    expect(state.battle.recentAttack).toEqual({
      sourceRootUUID: weapons[0].rootCardStack.uuid,
      sourceSubUUID: weapons[0].uuid,
      targetUUID: defenderShip.uuid,
      pointDefense: 0,
      shield: 0,
      armour: 0,
      damage: 3
    });
    expect(defenderShip.damage).toBe(3);
    expect(weapons.map(w => w.attackAvailable)).toEqual([false, true]);
    expect(match.intervention).toBeInstanceOf(InterventionAttack);
    expect((<InterventionAttack>match.intervention).src).toBe(weapons[1]);
    expect(state.intervention?.attack?.sourceSubUUID).toBe(weapons[1].uuid);
    expect(match.pendingActionPlayerNo).toBe(1);
  });
});

describe('MsgTypeInbound.Handcard with selectable card options', () => {
  let match: Match;
  let socketMocks: [SocketMock, SocketMock];
  let player: Player;
  let torpedoStack: CardStack;
  let tributeStack: CardStack;
  let ownHull: CardStack;
  let playHandCard: (...args: unknown[]) => void;

  beforeEach(() => {
    socketMocks = [createSocketMock(0), createSocketMock(1)];
    match = new Match('test-room', socketMocks[0].socket, socketMocks[1].socket);
    match.activePlayerNo = 0;
    match.pendingActionPlayerNo = 0;
    match.turnPhase = TurnPhase.Build;
    player = match.players[0];
    player.actionPool.push(new CardAction(CardType.Equipment));
    torpedoStack = new RootCardStack(new Card555(), Zone.Hand, player);
    tributeStack = new RootCardStack(new MockHullCard(301), Zone.Hand, player);
    player.hand.push(torpedoStack, tributeStack);
    ownHull = new RootCardStack(new MockHullCard(302, { hp: 5, phi: 1 }), Zone.Orbital, player);
    player.cardStacks.push(ownHull);
    gameSocketListeners(createIoMock(socketMocks.map(sm => sm.socket)), socketMocks[0].socket);
    const registration = socketMocks[0].on.mock.calls.find(([event]) => event == MsgTypeInbound.Handcard);
    if (!registration) throw new Error('Handcard handler was not registered');
    playHandCard = registration[1];
  });

  test('plays the card and discards the selected tribute', () => {
    playHandCard(torpedoStack.uuid, ownHull.uuid, [301]);

    expect(player.hand).toEqual([]);
    expect(player.discardPile).toContain(tributeStack.card);
    expect(ownHull.cardStacks).toContain(torpedoStack);
  });

  test('rejects the play without tribute selection', () => {
    playHandCard(torpedoStack.uuid, ownHull.uuid);

    expect(player.hand).toEqual([torpedoStack, tributeStack]);
    expect(player.discardPile).toEqual([]);
    expect(ownHull.cardStacks).not.toContain(torpedoStack);
  });

  test('rejects the play with a tribute outside the selectable options', () => {
    playHandCard(torpedoStack.uuid, ownHull.uuid, [999]);

    expect(player.hand).toEqual([torpedoStack, tributeStack]);
    expect(player.discardPile).toEqual([]);
    expect(ownHull.cardStacks).not.toContain(torpedoStack);
  });
});

describe('MsgTypeInbound.Disconnect with reconnection grace', () => {
  afterEach(() => {
    allActiveMatches().forEach(unregisterMatch);
    jest.restoreAllMocks();
  });

  test('marks the player as disconnected without ending the match', () => {
    const { match, socketMocks } = createCombatMatch();
    gameSocketListeners(createIoMock(socketMocks.map(sm => sm.socket)), socketMocks[0].socket);
    const registration = socketMocks[0].on.mock.calls.find(([event]) => event == MsgTypeInbound.Disconnect);
    if (!registration) throw new Error('Disconnect handler was not registered');

    registration[1]();

    expect(match.players[0].disconnectedSince).toBeDefined();
    expect(match.gameResult.gameOver).toBe(false);
  });

  test('does not mark the player as disconnected from a stale socket', () => {
    const { match, socketMocks } = createCombatMatch();
    gameSocketListeners(createIoMock(socketMocks.map(sm => sm.socket)), socketMocks[0].socket);
    const registration = socketMocks[0].on.mock.calls.find(([event]) => event == MsgTypeInbound.Disconnect);
    if (!registration) throw new Error('Disconnect handler was not registered');
    // The player already rejoined the match with a new socket
    match.players[0].socketId = 'socket-rejoined';

    registration[1]();

    expect(match.players[0].disconnectedSince).toBeUndefined();
  });
});

describe('gameCron with reconnection grace', () => {
  afterEach(() => {
    allActiveMatches().forEach(unregisterMatch);
    jest.restoreAllMocks();
  });

  test('keeps the match alive while the disconnected player is within the grace window', () => {
    const { match, socketMocks } = createCombatMatch();
    registerMatch(match);
    match.players[0].disconnectedSince = Date.now();

    gameCron(createIoMock(socketMocks.map(sm => sm.socket)));

    expect(match.gameResult.gameOver).toBe(false);
    expect(match.players[0].disconnectedSince).toBeDefined();
  });

  test('surrenders a player whose grace window expired and delivers the state to the remaining player', () => {
    const { match, socketMocks } = createCombatMatch();
    registerMatch(match);
    jest.spyOn(match.gameResult, 'persistEarnings').mockResolvedValue(undefined);
    match.players[0].disconnectedSince = Date.now() - (rules.reconnectGracePeriod * 1000 + 1000);
    socketMocks[0].emit.mockClear();

    // The surrendered player's socket is gone; only the remaining player is reachable
    gameCron(createIoMock([socketMocks[1].socket]));

    expect(match.gameResult.gameOver).toBe(true);
    expect(match.gameResult.type).toBe(GameResultType.Surrender);
    expect(match.gameResult.winnerNo).toBe(1);
    expect(match.players[0].disconnectedSince).toBeUndefined();

    const state = getEmittedState(socketMocks[1]);
    expect(state.gameResult?.type).toBe(GameResultType.Surrender);
    expect(state.gameResult?.won).toBe(true);
    // The remaining player received the final state and therefore the result;
    // the surrendered player is still owed the delivery on their next login
    expect(match.players[1].resultDelivered).toBe(true);
    expect(match.players[0].resultDelivered).toBeUndefined();
  });

  test('unregisters finished matches once every player received the result', () => {
    const { match, socketMocks } = createCombatMatch();
    registerMatch(match);
    match.gameResult.gameOver = true;
    match.players.forEach(p => {
      p.resultDelivered = true;
    });

    gameCron(createIoMock(socketMocks.map(sm => sm.socket)));

    expect(allActiveMatches()).not.toContain(match);
  });

  test('keeps a finished match registered while a player has not received the result', () => {
    const { match, socketMocks } = createCombatMatch();
    registerMatch(match);
    match.gameResult.gameOver = true;
    match.players[0].resultDelivered = true;

    gameCron(createIoMock(socketMocks.map(sm => sm.socket)));

    expect(allActiveMatches()).toContain(match);
  });

  test('unregisters a finished match after the result delivery period expired', () => {
    const { match, socketMocks } = createCombatMatch();
    registerMatch(match);
    match.gameResult.gameOver = true;
    match.gameOverSince = Date.now() - (rules.resultDeliveryPeriod * 1000 + 1000);

    gameCron(createIoMock(socketMocks.map(sm => sm.socket)));

    expect(allActiveMatches()).not.toContain(match);
  });
});

describe('verifyReadyConditions', () => {
  test('blocks active Build ready when a card stack has insufficient energy and no intervention is open', () => {
    const { match } = createCombatMatch();
    match.turnPhase = TurnPhase.Build;
    const activePlayer = match.players[0];
    jest.spyOn(activePlayer.cardStacks[0], 'hasInsufficientEnergy', 'get').mockReturnValue(true);

    expect(verifyReadyConditions(activePlayer, TurnPhase.Build)).toBe(false);
  });

  test('allows inactive Build ready and open interventions despite insufficient energy', () => {
    const { match } = createCombatMatch();
    match.turnPhase = TurnPhase.Build;
    const inactivePlayer = match.players[1];
    jest.spyOn(inactivePlayer.cardStacks[0], 'hasInsufficientEnergy', 'get').mockReturnValue(true);
    expect(verifyReadyConditions(inactivePlayer, TurnPhase.Build)).toBe(true);

    const activePlayer = match.players[0];
    jest.spyOn(activePlayer.cardStacks[0], 'hasInsufficientEnergy', 'get').mockReturnValue(true);
    match.intervention = new InterventionAttack(
      match,
      activePlayer.cardStacks[0],
      inactivePlayer.cardStacks[0]
    );
    expect(verifyReadyConditions(activePlayer, TurnPhase.Build)).toBe(true);
  });

  test('blocks End ready only when over hand card limit without an open intervention', () => {
    const { match } = createCombatMatch();
    match.turnPhase = TurnPhase.End;
    const activePlayer = match.players[0];
    for (let i = 0; i <= rules.maxHandCards; i++) {
      activePlayer.hand.push(new RootCardStack(new MockHullCard(50 + i), Zone.Hand, activePlayer));
    }
    expect(verifyReadyConditions(activePlayer, TurnPhase.End)).toBe(false);

    match.intervention = new InterventionAttack(
      match,
      activePlayer.cardStacks[0],
      match.players[1].cardStacks[0]
    );
    expect(verifyReadyConditions(activePlayer, TurnPhase.End)).toBe(true);
  });
});
