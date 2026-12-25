class OCConstants {
  // Image ID 0 is the card back side; IDs below 100 are reserved for special card images.
  // The colony card lives at the edition 1 block start (ID 100); further colony card variants
  // may later occupy the remaining edition block starts (200, 300, ...).
  colonyID = 100;
  cardBackSideID = 0;
  magicLinkTTL = 24;
  /**
   * Placeholder id in the attack event for the attack-all action: instead of a single
   * ship and weapon uuid, the client sends this id twice to attack with all weapons.
   * The action is only offered against the opponent's colony at battle range 1.
   */
  attackAllID = '*';
}

export const constants = new OCConstants();
