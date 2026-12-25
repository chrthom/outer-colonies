import CardStack from './card_stack';
import CardProfile, { AttackProfile, CardProfileConfig } from './card_profile';
import {
  CardType,
  Zone,
  CardDurability,
  InterventionType,
  CardSubtype,
  TacticDiscipline,
  DefenseType,
  RechargeRate
} from '../../shared/config/enums';
import ActionPool from './action_pool';
import Player from '../game_state/player';
import TacticCard from './types/tactic_card';
import { logger } from '../utils/logger';
import { rules } from '../../shared/config/rules';

export type CardRarity = 0 | 1 | 2 | 3 | 4 | 5;

export default abstract class Card {
  readonly id: number;
  readonly name: string;
  readonly type: CardType;
  readonly rarity: CardRarity;
  readonly profile: CardProfile;
  constructor(id: number, name: string, type: CardType, rarity: CardRarity, profile?: CardProfileConfig) {
    this.id = id;
    this.name = name;
    this.type = type;
    this.rarity = rarity;
    this.profile = new CardProfile(profile);
  }
  abstract getValidTargets(player: Player): CardStack[];
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  attack(attackingShip: CardStack, target: CardStack, interventionCard?: TacticCard): AttackResult {
    return new AttackResult(0);
  }
  get canAttack(): boolean {
    return false;
  }
  get canDefend(): boolean {
    const p = this.profile;
    return [p.armour, p.shield, p.pointDefense].some(n => n > 0);
  }
  canIntervene(intervention: InterventionType): boolean {
    return intervention == this.interventionType;
  }
  protected get interventionType(): InterventionType | undefined {
    return undefined;
  }
  deactivationPriority(cardStack: CardStack): number {
    let priority = this.rechargeRate == RechargeRate.PerAttack ? 0 : 15;
    priority += Math.max(this.profile.armour, this.profile.shield, this.profile.pointDefense) * 4;
    priority += cardStack.zone == Zone.Colony ? 2 : 0;
    priority += this.isColonyDefense ? 0 : 1;
    return priority;
  }
  get isColonyDefense(): boolean {
    return false;
  }
  get durability(): CardDurability {
    return CardDurability.Permanent;
  }
  get isAttachSelfManaging(): boolean {
    return false;
  }
  get rechargeRate(): RechargeRate {
    return RechargeRate.PerBattle;
  }
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  canBeRetracted(isRootCard: boolean): boolean {
    return true;
  }
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  isInRange(range: number): boolean {
    return false;
  }
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  isFlightReady(cards: Card[]): boolean {
    return false;
  }
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  onDestruction(player: Player) {}
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  onEnterGameSelectableCardOptions(player: Player): number[] | undefined {
    return undefined;
  }
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  onEnterGameNumberOfSelectableCardOptions(player: Player): number {
    return 0;
  }
  /**
   * Checks whether the client-supplied optional parameters of a hand card play are a
   * valid selection: exactly {@link onEnterGameNumberOfSelectableCardOptions} card ids,
   * each one of the {@link onEnterGameSelectableCardOptions} for the given player (#1014).
   */
  hasValidEnterGameOptionalParameters(player: Player, optionalParameters: number[] | undefined): boolean {
    const requiredCount = this.onEnterGameNumberOfSelectableCardOptions(player);
    if (requiredCount == 0) return !optionalParameters || optionalParameters.length == 0;
    const selectableOptions = this.onEnterGameSelectableCardOptions(player) ?? [];
    return (
      optionalParameters != undefined &&
      optionalParameters.length == requiredCount &&
      optionalParameters.every(id => selectableOptions.includes(id))
    );
  }
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  onMissionCompletion(player: Player) {}
  abstract onEnterGame(
    player: Player,
    target: CardStack,
    cardStack: CardStack,
    optionalParameters?: number[]
  ): void;
  abstract onLeaveGame(player: Player): void;
  abstract onStartTurn(player: Player, cardSTack: CardStack): void;
  abstract onEndTurn(player: Player, source: CardStack): void;
  get actionPool(): ActionPool {
    return new ActionPool();
  }
  protected addToActionPool(player: Player) {
    player.actionPool.push(...this.actionPool.pool);
  }
  protected removeFromActionPool(player: Player) {
    player.actionPool.remove(...this.actionPool.pool);
  }
  protected repairDamage(target: CardStack, amount: number) {
    target.damage -= Math.min(amount, target.damage);
  }
  /**
   * Removes all damage markers from the given card stack (full repair).
   */
  protected repairAllDamage(target: CardStack) {
    this.repairDamage(target, target.damage);
  }
  /**
   * Resolves a tribute paid with a hand card selected via optional parameters
   * and passes the UUID of the selected card to the given action.
   */
  protected tributeHandCard(
    player: Player,
    optionalParameters: number[] | undefined,
    action: (uuid: string) => void
  ) {
    const cardId = optionalParameters?.[0];
    if (cardId === undefined) return;
    const handCardUUID = player.hand.find(cs => cs.card.id == cardId)?.uuid;
    if (handCardUUID) action(handCardUUID);
    else this.warnTributeNotFound();
  }
  protected warnTributeNotFound() {
    logger.warn(`No card found for optional parameter when playing card '${this.name}'`);
  }
  protected additionalCardWhenDrawing(player: Player, ...cardTypes: CardSubtype[]) {
    const relevantCardDrawn = this.getDrawnCards(player).some(c =>
      cardTypes.some(
        ct =>
          c.type == ct ||
          (this.isTacticDiscipline(ct) && c.type == CardType.Tactic && (<TacticCard>c).discipline == ct)
      )
    );
    if (relevantCardDrawn) player.drawCards(1);
  }
  protected isTacticDiscipline(cardType: CardSubtype): boolean {
    return Object.values(TacticDiscipline)
      .map(td => <CardSubtype>td)
      .includes(cardType);
  }
  protected getDrawnCards(player: Player) {
    return player.hand.slice(-rules.cardsToDrawPerTurn).map(c => c.card);
  }
  protected rechargePerAttackDefenders(defendingShips: CardStack[]) {
    defendingShips
      .flatMap(cs => cs.cardStacks)
      .filter(cs => cs.card.rechargeRate == RechargeRate.PerAttack)
      .forEach(cs => (cs.defenseAvailable = true));
  }
  protected attackStep(
    target: CardStack,
    attackProfile: AttackProfile,
    defendingShips: CardStack[],
    attackResult: AttackResult,
    defenseType: DefenseType = DefenseType.PointDefense
  ): AttackResult {
    const fromProfile = (p: AttackProfile | CardProfile) => {
      switch (defenseType) {
        case DefenseType.Armour:
          return p.armour;
        case DefenseType.Shield:
          return p.shield;
        default:
          return p.pointDefense;
      }
    };
    const bestDefense = defendingShips
      .flatMap(cs => cs.cardStacks)
      .filter(cs => fromProfile(cs.card.profile) && cs.canDefend(target))
      .sort((a, b) => a.deactivationPriority - b.deactivationPriority)
      .pop();
    if (attackResult.damage == 0) {
      return attackResult;
    } else if (fromProfile(attackProfile) == 0 || !bestDefense) {
      switch (defenseType) {
        case DefenseType.Armour:
          return attackResult;
        case DefenseType.Shield:
          return this.attackStep(target, attackProfile, defendingShips, attackResult, DefenseType.Armour);
        default:
          return this.attackStep(target, attackProfile, defendingShips, attackResult, DefenseType.Shield);
      }
    } else {
      const damageReduction = fromProfile(attackProfile) * -fromProfile(bestDefense.profile);
      if (attackResult.damage >= damageReduction) bestDefense.defenseAvailable = false;
      const adjustedDamageReduction = Math.min(attackResult.damage, damageReduction);
      switch (defenseType) {
        case DefenseType.Armour:
          attackResult.armour += adjustedDamageReduction;
          break;
        case DefenseType.Shield:
          attackResult.shield += adjustedDamageReduction;
          break;
        default:
          attackResult.pointDefense += adjustedDamageReduction;
      }
      attackResult.damage -= adjustedDamageReduction;
      return this.attackStep(target, attackProfile, defendingShips, attackResult, defenseType);
    }
  }
}

export class AttackResult {
  pointDefense: number = 0;
  shield: number = 0;
  armour: number = 0;
  damage: number = 0;
  constructor(initialDamage: number) {
    this.damage = initialDamage;
  }
}
