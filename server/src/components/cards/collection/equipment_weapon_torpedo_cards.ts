import { CardType } from '../../../shared/config/enums';
import Player from '../../game_state/player';
import { removeFirstMatchingElement } from '../../utils/helpers';
import CardStack from '../card_stack';
import EquipmentCard, { EquipmentCardColonyKiller } from '../types/equipment_card';

export class Card109 extends EquipmentCard {
  constructor() {
    super(
      109,
      'Quantentorpedos',
      4,
      {
        energy: -1,
        phi: -1
      },
      {
        range: 2,
        damage: 28,
        pointDefense: -11,
        shield: -7,
        armour: -4
      }
    );
  }
}

export class Card127 extends EquipmentCard {
  constructor() {
    super(
      127,
      'Protontorpedos',
      3,
      {
        phi: -1
      },
      {
        range: 2,
        damage: 15,
        pointDefense: -6,
        shield: -7,
        armour: -4
      }
    );
  }
}

export class Card136 extends EquipmentCard {
  constructor() {
    super(
      136,
      'Plasmatorpedos',
      2,
      {
        phi: -1
      },
      {
        range: 2,
        damage: 10,
        pointDefense: -5,
        shield: 0,
        armour: -1
      }
    );
  }
}

export class Card150 extends EquipmentCardColonyKiller {
  constructor() {
    super(
      150,
      'Fusionsbombentorpedos',
      2,
      {
        phi: -1,
        omega: -1
      },
      {
        range: 2,
        damage: 14,
        pointDefense: -7,
        shield: -4,
        armour: -4
      }
    );
  }
}

export class Card167 extends EquipmentCardColonyKiller {
  constructor() {
    super(
      167,
      'Nukleare Torpedos',
      1,
      {
        phi: -1
      },
      {
        range: 2,
        damage: 10,
        pointDefense: -5,
        shield: -3,
        armour: -4
      }
    );
  }
}

export class Card216 extends EquipmentCard {
  constructor() {
    super(
      216,
      'Schwarmraketensystem',
      3,
      {
        phi: -1
      },
      {
        range: 2,
        damage: 8,
        pointDefense: -2,
        shield: 0,
        armour: -6
      }
    );
  }
}

export class Card304 extends EquipmentCard {
  constructor() {
    super(
      304,
      'Antimaterietorpedos',
      5,
      {
        energy: -1,
        phi: -1
      },
      {
        range: 2,
        damage: 24,
        pointDefense: -12,
        shield: 0,
        armour: -1
      }
    );
  }
}

export class Card318 extends EquipmentCardColonyKiller {
  constructor() {
    super(
      318,
      'Nova-Torpedos',
      3,
      {
        energy: -1,
        phi: -1
      },
      {
        range: 2,
        damage: 16,
        pointDefense: -8,
        shield: -4,
        armour: -3
      }
    );
  }
}

export class Card537 extends EquipmentCard {
  constructor() {
    super(
      537,
      'Langstreckentorpedos',
      2,
      {
        phi: -1
      },
      {
        range: 3,
        damage: 10,
        pointDefense: -5,
        shield: 0,
        armour: -1
      }
    );
  }
}

export class Card422 extends EquipmentCardColonyKiller {
  constructor() {
    super(
      422,
      'Feuersturmtorpedos',
      2,
      {
        phi: -1
      },
      {
        range: 2,
        damage: 8,
        pointDefense: -4,
        shield: 0,
        armour: -4
      }
    );
  }
}

export class Card554 extends EquipmentCard {
  constructor() {
    super(
      554,
      'Pegasus-Torpedos',
      1,
      {
        phi: -1
      },
      {
        range: 2,
        damage: 9,
        pointDefense: -4,
        shield: 0,
        armour: -4
      }
    );
  }
}

export class Card555 extends EquipmentCard {
  constructor() {
    super(
      555,
      'Penetrator-Torpedos',
      1,
      {
        phi: -1
      },
      {
        range: 2,
        damage: 8,
        pointDefense: -2,
        shield: -2,
        armour: -2
      }
    );
  }
  override getValidTargets(player: Player): CardStack[] {
    return player.hand.length > 1
      ? player.cardStacks.filter(cs => cs.type == CardType.Hull && cs.profileMatches(this.profile))
      : [];
  }
  override onEnterGame(
    player: Player,
    target: CardStack,
    cardStack: CardStack,
    optionalParameters?: number[]
  ) {
    this.tributeHandCard(player, optionalParameters, uuid => player.discardHandCards(uuid));
  }
  override onEnterGameSelectableCardOptions(player: Player): number[] | undefined {
    return removeFirstMatchingElement(player.hand.slice(), cs => cs.card.id == this.id).map(c => c.card.id);
  }
  override onEnterGameNumberOfSelectableCardOptions(): number {
    return 1;
  }
}

export const allCards = [
  new Card109(),
  new Card127(),
  new Card136(),
  new Card150(),
  new Card167(),
  new Card216(),
  new Card304(),
  new Card318(),
  new Card537(),
  new Card422(),
  new Card554(),
  new Card555()
];
