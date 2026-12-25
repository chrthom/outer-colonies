import Card from '../cards/card';
import CardStack, { RootCardStack } from '../cards/card_stack';
import {
  CardType,
  Zone,
  TurnPhase,
  BattleType,
  EventType,
  InterventionType
} from '../../shared/config/enums';
import { shuffle, spliceCardStackByUUID } from '../utils/helpers';
import ColonyCard from '../cards/types/colony_card';
import ActionPool from '../cards/action_pool';
import Match from './match';
import { InterventionTacticCard } from './intervention';
import { rules } from '../../shared/config/rules';

export default class Player {
  socketId?: string;
  userId?: number;
  name: string;
  match: Match;
  no: number;
  isBot: boolean;
  ready: boolean = false;
  deck: Card[];
  discardPile: Card[] = [];
  hand: CardStack[] = [];
  cardStacks: CardStack[];
  actionPool!: ActionPool;
  /** Timestamp (ms since epoch) when the player's socket disconnected from a running match; undefined while connected */
  disconnectedSince?: number;
  /** Whether the player's socket received the final state of the match; a finished match stays registered until every player's result was delivered (see gameCron in components/game.ts) */
  resultDelivered?: boolean;
  constructor(
    socketId: string | undefined,
    userId: number | undefined,
    name: string,
    match: Match,
    playerNo: number,
    deck: Card[],
    isBot: boolean = false
  ) {
    this.socketId = socketId;
    this.userId = userId;
    this.name = name;
    this.match = match;
    this.no = playerNo;
    this.isBot = isBot;
    this.deck = deck;
    this.cardStacks = [new RootCardStack(new ColonyCard(), Zone.Colony, this)];
    this.resetRemainingActions();
  }
  resetRemainingActions() {
    this.actionPool = this.originalActions;
  }
  callBackShipsFromNeutralZone() {
    this.cardStacks.filter(cs => cs.zone == Zone.Neutral).forEach(cs => (cs.zone = Zone.Orbital));
  }
  moveFlightReadyShipsToOrbit() {
    this.cardStacks
      .filter(cs => cs.zone == Zone.Colony && cs.isFlightReady)
      .forEach(cs => (cs.zone = Zone.Orbital));
  }
  shuffleDeck() {
    this.deck = shuffle(this.deck);
  }
  drawCards(num: number) {
    this.takeCards(this.pickCardsFromDeck(num));
  }
  /**
   * Moves all hand cards back into the deck and shuffles it (e.g. Heureka!);
   * unlike a discard, this must not reveal the moved cards to the opponents.
   */
  shuffleHandCardsIntoDeck() {
    this.deck.push(...this.hand.flatMap(cs => cs.cards));
    this.hand = [];
    this.shuffleDeck();
  }
  discardCards(...cards: Card[]) {
    this.discardPile.push(...cards);
  }
  discardHandCards(...uuids: string[]) {
    uuids.forEach(uuid => {
      const handCard = spliceCardStackByUUID(this.hand, uuid);
      if (handCard) {
        this.discardPile.push(...handCard.cards);
        this.match.addCardMovementEvent(EventType.Discard, handCard);
      }
    });
  }
  discardCardStacks(...uuids: string[]) {
    uuids.forEach(uuid => {
      const cardStack = this.cardStacks.find(cs => cs.uuid == uuid);
      cardStack?.discard();
    });
  }
  get colonyCardStack(): CardStack {
    const colonyCard = this.cardStacks.find(c => c.card.type == CardType.Colony);
    if (!colonyCard) throw Error('No colony card found');
    return colonyCard;
  }
  get isActivePlayer(): boolean {
    return this.no == this.match.activePlayerNo;
  }
  get isPendingPlayer(): boolean {
    return this.no == this.match.pendingActionPlayerNo;
  }
  get control(): number {
    return (this.no == 0 && this.match.control > 0) || (this.no == 1 && this.match.control < 0)
      ? Math.abs(this.match.control)
      : 0;
  }
  gainControl(control: number) {
    this.match.adjustControl(control * (this.no == 0 ? 1 : -1));
  }
  takeCard(card: Card): Card {
    this.takeCards([card]);
    return card;
  }
  /**
   * Takes the given cards into the player's hand as new hand card stacks.
   * @returns the newly created hand card stacks (with fresh UUIDs)
   */
  takeCards(cards: Card[]): CardStack[] {
    const newHandCardStacks = cards.map(c => new RootCardStack(c, Zone.Hand, this));
    this.hand.push(...newHandCardStacks);
    return newHandCardStacks;
  }
  pickCardFromDeck(): Card | undefined {
    const card = this.pickCardsFromDeck(1);
    return card.length == 1 ? card[0] : undefined;
  }
  pickCardsFromDeck(num: number): Card[] {
    if (this.deck.length < num) this.match.gameResult.setWinnerByDeckDepletion(this);
    return this.deck.splice(0, Math.min(num, this.deck.length));
  }
  pickCardsFromTopOfDiscardPile(num: number): Card[] {
    return num == 0 ? [] : this.discardPile.splice(-Math.min(num, this.discardPile.length));
  }
  playHandCard(handCard: CardStack, target: CardStack, optionalParameters?: number[]) {
    this.actionPool.activate(handCard.card);
    spliceCardStackByUUID(this.hand, handCard.uuid);
    if (handCard.type == CardType.Tactic) {
      this.match.highlightCard = handCard;
      new InterventionTacticCard(this.match, handCard, target, optionalParameters).init();
    } else {
      handCard.playHandCard(target, optionalParameters);
      this.match.checkToNextPhase();
    }
  }
  get handCardLimit(): number {
    return this.cardStacks.map(cs => cs.profile.handCardLimit).reduce((a, b) => a + b);
  }
  get originalActions(): ActionPool {
    return this.cardStacks.map(cs => cs.actionPool).reduce((a, b) => a.combine(b), new ActionPool());
  }
  get hasInsufficientEnergyCard(): boolean {
    return (
      this.isActivePlayer &&
      this.match.turnPhase == TurnPhase.Build &&
      this.cardStacks.some(cs => cs.hasInsufficientEnergy)
    );
  }

  /**
   * Handle automatic ready when timeout reaches 0
   * This method is called by the game cron when a player's timeout expires
   */
  handleAutomaticReady() {
    if (this.hand.length > this.handCardLimit) {
      this.dropExcessCards();
    }

    if (this.cardStacks.some(cs => cs.hasInsufficientEnergy)) {
      this.retractInsufficientEnergyCards();
    }

    const match = this.match;
    if (match.turnPhase == TurnPhase.Build) {
      if (match.pendingActionPlayerNo == this.no) {
        if (match.intervention?.type == InterventionType.TacticCard) {
          // Timeout on an open tactic card counter window (e.g. after the
          // defender played a raid reaction card): resolve the reaction like
          // a manual ready instead of advancing the phase, which would
          // discard the announced battle plan and strand the played card
          match.skipIntervention();
        } else if (match.pendingActionPlayerNo == match.activePlayerNo) {
          match.prepareBuildPhaseReaction({ type: BattleType.None, shipIds: [] });
        } else {
          // Explicitly close the raid start window on timeout: inaction
          // forfeits the defense fleet nomination, so the intervention is
          // removed instead of being silently discarded later
          if (match.intervention?.type == InterventionType.OpponentRaidStart) match.skipIntervention();
          match.prepareCombatPhase([]);
        }
      }
    } else if (match.turnPhase == TurnPhase.Combat) {
      if (match.pendingActionPlayerNo == this.no) {
        match.processBattleRound();
      }
    }

    match.countdown = rules.countdownTimer;
  }

  /**
   * Drop excess cards from hand when hand limit is exceeded
   */
  private dropExcessCards() {
    const cardsToDrop = this.hand.length - this.handCardLimit;
    if (cardsToDrop > 0) {
      const handCardUUIDs = this.hand.map(cs => cs.uuid).slice(0, cardsToDrop);
      this.discardHandCards(...handCardUUIDs);
    }
  }

  /**
   * Retract cards with insufficient energy
   */
  private retractInsufficientEnergyCards() {
    const cardStacksToRetract = this.cardStacks
      .filter(cs => cs.hasInsufficientEnergy)
      .sort((a, b) => a.profile.energy - b.profile.energy);

    for (const cardStack of cardStacksToRetract) {
      if (cardStack.canBeRetracted) {
        cardStack.retract();
      }
    }
  }
}
