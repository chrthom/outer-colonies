/**
 * Dev utility: print all card profiles and attack profiles as JSON on stdout,
 * using the same field names as misc/cards/cards.csv, so the server card data
 * can be cross-checked against the CSV (e.g. after balancing changes).
 *
 * Run from server/: npx ts-node dump_cards.ts > cards_dump.json
 * cards_dump.json is gitignored - regenerate it whenever needed.
 */
import CardCollection from './src/components/cards/collection/card_collection';
import TacticCard from './src/components/cards/types/tactic_card';
import EquipmentCard from './src/components/cards/types/equipment_card';

const out: Record<string, unknown> = {};
for (const card of CardCollection.allCards) {
  const p = card.profile;
  const ap = card instanceof TacticCard || card instanceof EquipmentCard ? card.attackProfile : undefined;
  out[card.id] = {
    id: card.id,
    name: card.name,
    type: card.type,
    rarity: card.rarity,
    discipline: card instanceof TacticCard ? card.discipline : null,
    theta: p.theta,
    xi: p.xi,
    phi: p.phi,
    omega: p.omega,
    delta: p.delta,
    psi: p.psi,
    energy: p.energy,
    speed: p.speed,
    hp: p.hp,
    armour: p.armour,
    shield: p.shield,
    abm: p.pointDefense,
    control: p.control,
    damage: ap?.damage ?? null,
    range: ap?.range ?? null,
    damage_abm: ap?.pointDefense ?? null,
    damage_shield: ap?.shield ?? null,
    damage_armour: ap?.armour ?? null
  };
}
process.stdout.write(JSON.stringify(out) + '\n');
