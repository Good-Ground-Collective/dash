import { describe, expect, it } from 'vitest';

import { HooksConfig } from '#src/config/hooks-config.js';
import { ToolServerConfig } from '#src/config/tool-server-config.js';

const environment = {
  DASH_STATE_DIR: '/scratch/state',
  AGENTIC_STATE_DIR: '/scratch/mailbox',
};

describe('ToolServerConfig', () => {
  it('reads the hooks configuration and the session the server started in from the environment', () => {
    const config = ToolServerConfig.fromEnvironment({
      ...environment,
      CLAUDE_CODE_SESSION_ID: 'startup-session',
    });

    expect(config.hooks).toEqual(HooksConfig.fromEnvironment(environment));
    expect(config.startupSessionId).toBe('startup-session');
    expect(config.environment).toEqual({
      ...environment,
      CLAUDE_CODE_SESSION_ID: 'startup-session',
    });
  });

  it('has no startup session when the environment has none or an empty one', () => {
    expect(
      ToolServerConfig.fromEnvironment({
        ...environment,
        CLAUDE_CODE_SESSION_ID: '',
      }).startupSessionId,
    ).toBeUndefined();
    expect(
      ToolServerConfig.fromEnvironment(environment).startupSessionId,
    ).toBeUndefined();
  });

  it('files a call under the session it names before the one the server started in', () => {
    const config = ToolServerConfig.fromEnvironment({
      ...environment,
      CLAUDE_CODE_SESSION_ID: 'startup-session',
    });

    expect(config.sessionFor('hook-session')).toBe('hook-session');
    expect(config.sessionFor(undefined)).toBe('startup-session');
  });

  it('refuses an environment that is missing or is not a record of optional strings', () => {
    const hooks = HooksConfig.fromEnvironment(environment);

    expect(() => Reflect.construct(ToolServerConfig, [{ hooks }])).toThrow();
    expect(() =>
      Reflect.construct(ToolServerConfig, [
        { hooks, environment: { PORT: 80 } },
      ]),
    ).toThrow();
    expect(
      () => new ToolServerConfig({ hooks, environment: { PORT: undefined } }),
    ).not.toThrow();
  });
});
