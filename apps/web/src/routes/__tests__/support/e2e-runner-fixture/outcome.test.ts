import { expect, test } from '@playwright/test';
import { z } from 'zod';

test('ends as its project is set to', () => {
  const { fails, skips } = z
    .object({ fails: z.boolean(), skips: z.boolean() })
    .parse(test.info().project.metadata);

  test.skip(skips);
  expect(fails).toBe(false);
});
