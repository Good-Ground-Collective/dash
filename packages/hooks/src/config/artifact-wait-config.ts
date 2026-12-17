import { z } from 'zod';

import { HooksConfig } from '#src/config/hooks-config.js';

const artifactWaitConfigPropsSchema = z.object({
  hooks: z.instanceof(HooksConfig),
  environment: z
    .record(z.string(), z.string().optional())
    .describe(
      "The environment the command was started with, which says where the relay's configuration is.",
    ),
});

export type ArtifactWaitConfigProps = z.input<
  typeof artifactWaitConfigPropsSchema
>;

/** What `dash-hooks artifact --wait` needs to start the relay after publishing: the hooks' state, and where the relay's configuration is looked for. */
export class ArtifactWaitConfig {
  readonly hooks: HooksConfig;
  readonly environment: NodeJS.ProcessEnv;

  constructor(props: ArtifactWaitConfigProps) {
    const valid = artifactWaitConfigPropsSchema.parse(props);

    this.hooks = valid.hooks;
    this.environment = valid.environment;
  }

  static fromEnvironment(
    environment: NodeJS.ProcessEnv = process.env,
  ): ArtifactWaitConfig {
    return new ArtifactWaitConfig({
      hooks: HooksConfig.fromEnvironment(environment),
      environment: { ...environment },
    });
  }
}
