import { CardType } from './enums';

export type MultipleCards = [amount: number, cardId: number];

export const starterDecks: MultipleCards[][] = [
  // Terranische Siedler
  [
    // Hull (16)
    [8, 160], // Leichter Frachter
    [2, 133], // Kreuzer
    [2, 116], // Kreuzer
    [2, 134], // Kreuzer
    [2, 446], // Außenposten
    // Equipment (21 - 13/14 Theta, 2/4 Xi)
    [3, 434], // Flechette-Werfer
    [3, 234], // Punktabwehrlaser
    [4, 224], // Mini-Railgun
    [3, 157], // Plasmawerfer
    [2, 125], // Kinetikwaffenbatterie
    [3, 170], // Strahlenschilde
    [3, 163], // Verbundpanzerung
    // Infrastructure (11)
    [2, 185], // Kraftwerk
    [2, 154], // Industriekomplex
    [2, 187], // Atomreaktor
    [1, 188], // Solarpanele
    [1, 172], // Ressourcensilo
    [1, 345], // Autonomer Stützpunkt
    [1, 147], // Kommandozentrale
    [1, 344], // Marsianisches Konsulat
    // Tactic (12)
    [4, 338], // Nachschub
    [2, 337], // Militärpioniere
    [2, 173], // Ausweichmanöver
    [2, 331], // Schadenskontrolle
    [1, 346], // Space Marines
    [1, 174] // Feldreparaturen
  ],

  // Freihändler-Clans
  [
    // Hull (19)
    [9, 348], // Kanonenboot
    [4, 221], // Schwerer Frachter
    [4, 327], // Schwerer Frachter
    [2, 446], // Außenposten
    // Equipment (21 - 6/6 Theta, 9/9 Xi)
    [6, 522], // Railgun
    [3, 130], // Flakartillerie
    [2, 237], // Bergbaulaser
    [2, 224], // Mini-Railgun
    [2, 339], // Gatling
    [3, 184], // Rumpferweiterung
    [3, 412], // Titanplattenpanzer
    // Infrastructure (9)
    [1, 145], // Fusionsreaktor
    [2, 244], // Atomreaktor
    [2, 245], // Solarpanele
    [1, 238], // Schugglernest
    [2, 138], // Handelsposten
    [1, 448], // Gewerbegebiet
    // Tactic (11)
    [2, 232], // Warenlieferung
    [2, 165], // Konvoi
    [1, 321], // Recycling
    [1, 236], // Handelsembargo
    [1, 235], // Blindgänger
    [4, 141] // Externe Arbeitskräfte
  ],

  // Trans-Jupiter Expedition
  [
    // Hull (18)
    [6, 351], // Mittelschwerer Frachter
    [4, 342], // Torpedoboot
    [3, 444], // Zerstörer
    [3, 445], // Zerstörer
    [2, 446], // Außenposten
    // Equipment (22 - 10/13 Theta, 2/3 Xi, 5/7 Phi)
    [2, 340], // Abfangraketenwerfer
    [3, 167], // Nukleare Torpedos
    [2, 182], // Dual-Lasergeschütz
    [3, 440], // Impulskanone
    [3, 168], // Automatikkanone
    [4, 179], // Pulskanone
    [2, 447], // Schildgondel
    [3, 240], // Ceramo-Stahl
    // Infrastructure (11)
    [2, 350], // Kraftwerk
    [2, 154], // Industriekomplex
    [1, 145], // Fusionsreaktor
    [2, 352], // Atomreaktor
    [1, 353], // Solarpanele
    [2, 435], // Schildkuppel
    [1, 169], // Planetares Verteidigungsnetz
    // Tactic (9)
    [2, 232], // Warenlieferung
    [2, 162], // Schildüberladung
    [1, 144], // Kalte Fusion
    [1, 176], // Gegenspionage
    [1, 231], // Unruhen schüren
    [1, 429], // Futuristische Industrie
    [1, 443] // Computer-Virus
  ]
];

/**
 * German display name of each starter deck, indexed like {@link starterDecks}.
 */
export const starterDeckNames: string[] = [
  'Terranische Siedler',
  'Freihändler-Clans',
  'Trans-Jupiter Expedition'
];

/**
 * German display metadata of a starter-deck card.
 */
export interface StarterDeckCardMeta {
  /** German card name as defined by the card implementation. */
  name: string;
  /** Card type used for accessible labeling and per-type deck statistics. */
  type: CardType;
}

/**
 * German display metadata of every starter-deck card, keyed by card ID.
 * Kept in sync with the card definitions in `server/src/components/cards/collection/`
 * by the starter-deck assertions in `card_collection.test.ts`.
 */
export const starterDeckCardMeta: Record<number, StarterDeckCardMeta> = {
  116: { name: 'Kreuzer (Kern)', type: CardType.Hull },
  125: { name: 'Kinetikwaffenbatterie', type: CardType.Equipment },
  130: { name: 'Flakartillerie', type: CardType.Equipment },
  133: { name: 'Kreuzer (Bug)', type: CardType.Hull },
  134: { name: 'Kreuzer (Heck)', type: CardType.Hull },
  138: { name: 'Handelsunternehmen', type: CardType.Infrastructure },
  141: { name: 'Externe Arbeitskräfte', type: CardType.Tactic },
  144: { name: 'Kalte Fusion', type: CardType.Tactic },
  145: { name: 'Fusionsreaktor', type: CardType.Infrastructure },
  147: { name: 'Kommandozentrale', type: CardType.Infrastructure },
  154: { name: 'Industriekomplex', type: CardType.Infrastructure },
  157: { name: 'Plasmawerfer', type: CardType.Equipment },
  160: { name: 'Leichter Frachter', type: CardType.Hull },
  162: { name: 'Schildüberladung', type: CardType.Tactic },
  163: { name: 'Verbundpanzerung', type: CardType.Equipment },
  165: { name: 'Konvoi', type: CardType.Tactic },
  167: { name: 'Nukleare Torpedos', type: CardType.Equipment },
  168: { name: 'Automatikkanone', type: CardType.Equipment },
  169: { name: 'Verteidigungsnetz', type: CardType.Infrastructure },
  170: { name: 'Strahlenschilde', type: CardType.Equipment },
  172: { name: 'Ressourcensilo', type: CardType.Infrastructure },
  173: { name: 'Ausweichmanöver', type: CardType.Tactic },
  174: { name: 'Feldreparaturen', type: CardType.Tactic },
  176: { name: 'Gegenspionage', type: CardType.Tactic },
  179: { name: 'Pulskanone', type: CardType.Equipment },
  182: { name: 'Dual-Lasergeschütz', type: CardType.Equipment },
  184: { name: 'Rumpferweiterung', type: CardType.Equipment },
  185: { name: 'Kraftwerk', type: CardType.Infrastructure },
  187: { name: 'Atomreaktor', type: CardType.Infrastructure },
  188: { name: 'Solarpanele', type: CardType.Infrastructure },
  221: { name: 'Schwerer Frachter (Bug)', type: CardType.Hull },
  224: { name: 'Mini-Railgun', type: CardType.Equipment },
  231: { name: 'Unruhen schüren', type: CardType.Tactic },
  232: { name: 'Warenlieferung', type: CardType.Tactic },
  234: { name: 'Punktabwehrlaser', type: CardType.Equipment },
  235: { name: 'Blindgänger', type: CardType.Tactic },
  236: { name: 'Handelsembargo', type: CardType.Tactic },
  237: { name: 'Bergbaulaser', type: CardType.Equipment },
  238: { name: 'Schmugglernest', type: CardType.Infrastructure },
  240: { name: 'Ceramo-Stahl', type: CardType.Equipment },
  244: { name: 'Atomreaktor', type: CardType.Infrastructure },
  245: { name: 'Solarpanele', type: CardType.Infrastructure },
  321: { name: 'Recycling', type: CardType.Tactic },
  327: { name: 'Schwerer Frachter (Heck)', type: CardType.Hull },
  331: { name: 'Schadenskontrolle', type: CardType.Tactic },
  337: { name: 'Militärpioniere', type: CardType.Tactic },
  338: { name: 'Nachschub', type: CardType.Tactic },
  339: { name: 'Gatling', type: CardType.Equipment },
  340: { name: 'Abfangraketenwerfer', type: CardType.Equipment },
  342: { name: 'Torpedoboot', type: CardType.Hull },
  344: { name: 'Marsianisches Konsulat', type: CardType.Infrastructure },
  345: { name: 'Autonomer Stützpunkt', type: CardType.Infrastructure },
  346: { name: 'Space Marines', type: CardType.Tactic },
  348: { name: 'Kanonenboot', type: CardType.Hull },
  350: { name: 'Kraftwerk', type: CardType.Infrastructure },
  351: { name: 'Korvette', type: CardType.Hull },
  352: { name: 'Atomreaktor', type: CardType.Infrastructure },
  353: { name: 'Solarpanele', type: CardType.Infrastructure },
  412: { name: 'Titanplattenpanzer', type: CardType.Equipment },
  429: { name: 'Futuristische Industrie', type: CardType.Tactic },
  434: { name: 'Flechette-Werfer', type: CardType.Equipment },
  435: { name: 'Schildkuppel', type: CardType.Infrastructure },
  440: { name: 'Impulskanone', type: CardType.Equipment },
  443: { name: 'Computer-Virus', type: CardType.Tactic },
  444: { name: 'Zerstörer (Bug)', type: CardType.Hull },
  445: { name: 'Zerstörer (Heck)', type: CardType.Hull },
  446: { name: 'Orbitaler Außenposten', type: CardType.Hull },
  447: { name: 'Schildgondel', type: CardType.Equipment },
  448: { name: 'Gewerbegebiet', type: CardType.Infrastructure },
  522: { name: 'Railgun', type: CardType.Equipment }
};
