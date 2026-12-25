import { readFileSync } from 'fs';
import { join } from 'path';
import Card from './card';
import CardCollection from './collection/card_collection';
import { AttackProfile } from './card_profile';

const CSV_PATH = join(__dirname, '..', '..', '..', '..', 'misc', 'cards', 'cards.csv');

type CsvRow = { [column: string]: string };

// Parses one cards.csv line: semicolon-separated fields, quoted strings, doubled quotes as escapes
const parseCsvLine = (line: string): string[] => {
  const fields: string[] = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (inQuotes) {
      if (char == '"') {
        if (line[i + 1] == '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
    } else if (char == '"') {
      inQuotes = true;
    } else if (char == ';') {
      fields.push(field);
      field = '';
    } else {
      field += char;
    }
  }
  fields.push(field);
  return fields;
};

const loadCsvRows = (): CsvRow[] => {
  const lines = readFileSync(CSV_PATH, 'utf-8')
    .split(/\r?\n/)
    .filter(line => line.length > 0);
  const header = parseCsvLine(lines[0]);
  return lines.slice(1).map(line => {
    const values = parseCsvLine(line);
    return Object.fromEntries(header.map((column, i) => [column, values[i] ?? '']));
  });
};

// Documented CSV ↔ server mapping: empty and "0" map to 0, "X" (full absorption) to -99, otherwise the numeric value
const csvToServerValue = (value: string): number => {
  if (value == '') return 0;
  if (value == 'X') return -99;
  return parseInt(value, 10);
};

const attackProfileColumns: [string, keyof AttackProfile][] = [
  ['range', 'range'],
  ['damage', 'damage'],
  ['damage_abm', 'pointDefense'],
  ['damage_shield', 'shield'],
  ['damage_armour', 'armour']
];

// EquipmentCard and TacticCard carry the optional attackProfile, the Card base class does not
const attackProfileOf = (card: Card): AttackProfile | undefined =>
  (card as unknown as { attackProfile?: AttackProfile }).attackProfile;

describe('Card collection consistency with misc/cards/cards.csv', () => {
  const csvRows = loadCsvRows();
  const csvRowsById = new Map(csvRows.map(row => [parseInt(row['id'], 10), row]));

  it('keeps the attack profile of every implemented CSV card in sync with the server', () => {
    // Colony rows have no server counterpart in CardCollection: the colony is modeled as a single id-0 ColonyCard, not as playable cards
    const implementedRows = csvRows.filter(row => row['implemented'] == 'yes' && row['type'] != 'colony');
    expect(implementedRows.length).toBeGreaterThan(50);
    const mismatches: string[] = [];
    for (const row of implementedRows) {
      const id = parseInt(row['id'], 10);
      const card = CardCollection.cards[id];
      if (!card) {
        mismatches.push(`${id} ${row['title']}: implemented in cards.csv, but no server card exists`);
        continue;
      }
      const effectiveProfile: AttackProfile = attackProfileOf(card) ?? {
        range: 0,
        damage: 0,
        pointDefense: 0,
        shield: 0,
        armour: 0
      };
      for (const [column, key] of attackProfileColumns) {
        const expected = csvToServerValue(row[column]);
        if (effectiveProfile[key] != expected) {
          mismatches.push(
            `${id} ${card.name}: server ${key} is ${effectiveProfile[key]}, cards.csv column ${column} is "${row[column]}" (expected ${expected})`
          );
        }
      }
    }
    expect(mismatches).toEqual([]);
  });

  it('has an implemented cards.csv row for every server card with an attack profile', () => {
    const mismatches: string[] = [];
    for (const card of CardCollection.allCards) {
      if (!attackProfileOf(card)) continue;
      const row = csvRowsById.get(card.id);
      if (!row || row['implemented'] != 'yes') {
        mismatches.push(
          `${card.id} ${card.name}: has a server attack profile, but no implemented cards.csv row`
        );
      }
    }
    expect(mismatches).toEqual([]);
  });
});
