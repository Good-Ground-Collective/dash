import { describe, expect, it } from 'vitest';

import { ArtifactWaitConfig } from '#src/config/artifact-wait-config.js';

describe('ArtifactWaitConfig', () => {
  it('reads the hooks state from the environment and keeps the environment for the relay configuration', () => {
    const environment = {
      DASH_STATE_DIR: '/state/dash',
      AGENTIC_STATE_DIR: '/state/mailbox',
      XDG_CONFIG_HOME: '/config',
    };

    const config = ArtifactWaitConfig.fromEnvironment(environment);

    expect({
      stateDirectory: config.hooks.stateDirectory,
      mailboxRoot: config.hooks.mailboxRoot,
      environment: config.environment,
    }).toEqual({
      stateDirectory: '/state/dash',
      mailboxRoot: '/state/mailbox',
      environment,
    });
  });
});
