import { describe, expect, it } from 'vitest';

import { ActionRecipients } from '#src/agents/definitions/action-recipients/action-recipients.ts';

describe('ActionRecipients', () => {
  it.each([
    { name: 'another owner', ownerUserId: 'ada', told: ['ada', 'grace'] },
    { name: 'the actor as owner', ownerUserId: 'grace', told: ['grace'] },
    { name: 'no owner', ownerUserId: null, told: ['grace'] },
    { name: 'an unknown account', ownerUserId: undefined, told: ['grace'] },
  ])('tells $told with $name', ({ ownerUserId, told }) => {
    expect(ActionRecipients.of({ ownerUserId, actorUserId: 'grace' })).toEqual(
      told,
    );
  });
});
