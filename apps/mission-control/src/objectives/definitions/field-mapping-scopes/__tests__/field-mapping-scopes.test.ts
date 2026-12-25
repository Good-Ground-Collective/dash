import { describe, expect, it } from 'vitest';

import { FieldMappingScopes } from '#src/objectives/definitions/field-mapping-scopes/field-mapping-scopes.ts';

describe('FieldMappingScopes.ownerLoginOf', () => {
  it.each(['orgs', 'users'])(
    'reads the login from a Project’s /%s/ address',
    (ownerPath) => {
      expect(
        FieldMappingScopes.ownerLoginOf(
          `https://github.com/${ownerPath}/ada/projects/1`,
        ),
      ).toBe('ada');
    },
  );

  it('reads no login from another address', () => {
    expect(
      FieldMappingScopes.ownerLoginOf('https://github.com/ada/app/issues/1'),
    ).toBeUndefined();
  });
});
