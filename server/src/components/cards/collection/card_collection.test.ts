import { CardType } from '../../../shared/config/enums';
import { constants } from '../../../shared/config/constants';
import { editions } from '../../../shared/config/editions';
import { starterDecks, starterDeckCardMeta, starterDeckNames } from '../../../shared/config/starter_decks';
import CardProfile, { AttackProfile } from '../card_profile';
import EquipmentCard from '../types/equipment_card';
import CardCollection from './card_collection';

const allCards = [...CardCollection.allCards].sort((a, b) => a.id - b.id);

test('no two registered cards should share the same id', () => {
  const ids = CardCollection.allCards.map(c => c.id);
  expect(new Set(ids).size).toBe(ids.length);
});

test('the colony card is registered at its reserved ID', () => {
  const colony = CardCollection.cards[constants.colonyID];
  expect(colony).toBeDefined();
  expect(colony.type).toBe(CardType.Colony);
});

Object.keys(editions)
  .map(Number)
  .forEach(edition => {
    test(`booster content of edition ${edition} never contains colony cards`, () => {
      for (let i = 0; i < 50; i++) {
        expect(CardCollection.generateBoosterContent(edition).some(c => c.type == CardType.Colony)).toBe(
          false
        );
      }
    });
  });

const equipmentCards = allCards.filter(c => c.type == CardType.Equipment);
const infrastructureCards = allCards.filter(c => c.type == CardType.Infrastructure);
const weaponCards = equipmentCards.map(c => <EquipmentCard>c).filter(c => c.canAttack);

equipmentCards
  .concat(infrastructureCards)
  .filter(c => ![124, 545].includes(c.id))
  .forEach(c => {
    ['theta', 'xi', 'phi', 'omega', 'delta', 'psi'].forEach(v => {
      test(`"${c.name}" (${c.id}) profile ${v} socket value should be 0 or less`, () => {
        expect(c.profile[v as keyof CardProfile]).toBeLessThanOrEqual(0);
      });
    });
  });

weaponCards.forEach(c => {
  ['armour', 'shield', 'pointDefense'].forEach(v => {
    test(`"${c.name}" (${c.id}) attack profile ${v} value should be 0 or less`, () => {
      expect(c.attackProfile).not.toBeUndefined();
      if (c.attackProfile) {
        expect(c.attackProfile[v as keyof AttackProfile]).toBeLessThanOrEqual(0);
      }
    });
  });
});

test('starter deck names match the number of starter decks', () => {
  expect(starterDeckNames.length).toBe(starterDecks.length);
});

test('starter deck card metadata contains exactly the starter deck cards', () => {
  const usedCardIds = new Set(starterDecks.flat().map(c => c[1]));
  const metaCardIds = new Set(Object.keys(starterDeckCardMeta).map(Number));
  expect(metaCardIds).toEqual(usedCardIds);
});

starterDecks.flat().forEach(([amount, cardId]) => {
  test(`starter deck card ${cardId} metadata should match its card definition`, () => {
    const card = CardCollection.cards[cardId];
    const meta = starterDeckCardMeta[cardId];
    expect(card).toBeDefined();
    expect(meta).toBeDefined();
    expect(meta.name).toBe(card.name);
    expect(meta.type).toBe(card.type);
  });
  test(`starter deck card ${cardId} amount should be positive`, () => {
    expect(amount).toBeGreaterThan(0);
  });
});

// Colony cards are excluded from booster content, so the ID-sorted rarity ordering
// invariant of the collectible cards does not apply to them.
const orderedCards = allCards.filter(c => c.type != CardType.Colony);

orderedCards.forEach((c, index, a) => {
  test(`"${c.name}" (${c.id}) rarity should be between 0 and 5`, () => {
    expect(c.rarity).toBeLessThanOrEqual(5);
    expect(c.rarity).toBeGreaterThanOrEqual(0);
  });
  if (index + 1 == a.length || Math.floor(c.id / 100) < Math.floor(a[index + 1].id / 100)) {
    test(`"${c.name}" (${c.id}) rarity should be between 0 as last card of edition`, () => {
      expect(c.rarity).toBe(0);
    });
  } else {
    test(`"${c.name}" (${c.id}) rarity should be greater than or equal to "${a[index + 1].name}" (${
      a[index + 1].id
    }) rarity`, () => {
      expect(c.rarity).toBeGreaterThanOrEqual(a[index + 1].rarity);
    });
  }
});
