import { z } from 'zod';

const iosFixtureVariableSchemas = z.object({
  DASH_WRITE_IOS_FIXTURES: z.string().optional(),
});

/** Whether this run regenerates the golden files the iOS app decodes. Ordinary runs only validate, so they never dirty the tree. */
export class IosFixtureEnvironment {
  static writesFixtures(
    variables: Record<string, string | undefined> = process.env,
  ): boolean {
    return (
      iosFixtureVariableSchemas.parse(variables).DASH_WRITE_IOS_FIXTURES === '1'
    );
  }
}
