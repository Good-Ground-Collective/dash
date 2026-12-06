import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { StandardKitPreview } from '#src/serving/services/kit-preview/standard-kit-preview.ts';

const skillKitDirectory = new URL(
  '../../../../../../../plugins/dash-heartbeats/skills/dash-artifacts/kit/',
  import.meta.url,
);

describe('the kit copy in the dash-artifacts skill', () => {
  it.each(new StandardKitPreview().files())(
    'matches what the origin builds for $name',
    ({ name, content }) => {
      const shipped = readFileSync(new URL(name, skillKitDirectory), 'utf8');

      expect(
        shipped === content,
        `Run "pnpm --filter @dash/artifact-origin sync-kit-preview" and commit the result: ${name} is out of step with the origin's build.`,
      ).toBe(true);
    },
  );

  it('carries the tokens and the bridge an artifact is previewed with', () => {
    const [css, bridge] = new StandardKitPreview().files();

    expect(css?.content).toContain("[data-theme='disciplined']");
    expect(css?.content).toContain('--ink');
    expect(bridge?.content).toContain('window');
  });
});
