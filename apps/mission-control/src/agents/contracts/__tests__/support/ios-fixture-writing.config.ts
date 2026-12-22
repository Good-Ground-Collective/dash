import { z } from 'zod';

const iosFixtureWritingEnvironmentSchema = z
  .object({
    DASH_WRITE_IOS_FIXTURES: z
      .enum(['1'])
      .optional()
      .describe('Set to `1` to rewrite the golden files the iOS app reads.'),
  })
  .transform((env) => ({
    writesFixtures: env.DASH_WRITE_IOS_FIXTURES === '1',
  }));

/** Whether this run regenerates the golden files the iOS app decodes. Ordinary runs only validate, so they never dirty the tree. */
export class IosFixtureWritingConfig {
  static writesFixtures(): boolean {
    return iosFixtureWritingEnvironmentSchema.parse(process.env).writesFixtures;
  }
}
