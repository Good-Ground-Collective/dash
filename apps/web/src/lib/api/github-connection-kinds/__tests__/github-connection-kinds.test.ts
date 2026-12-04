import { describe, expect, it } from 'vitest';

import { GithubConnectionKinds } from '#lib/api/github-connection-kinds/github-connection-kinds.ts';

describe('GithubConnectionKinds.label', () => {
  it('names how each kind of connection was made', () => {
    expect(GithubConnectionKinds.label('owned')).toBe('GitHub App');
    expect(GithubConnectionKinds.label('guest')).toBe('Guest token');
  });
});
