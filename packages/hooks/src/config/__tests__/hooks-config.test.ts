import { homedir } from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { HooksConfig } from '#src/config/hooks-config.js';

const defaultDirectory = path.join(homedir(), '.local', 'state', 'dash');

describe('HooksConfig.fromEnvironment state directory', () => {
  it('uses an absolute DASH_STATE_DIR as is', () => {
    const config = HooksConfig.fromEnvironment({
      DASH_STATE_DIR: '/var/dash',
      XDG_STATE_HOME: '/xdg',
    });

    expect(config.stateDirectory).toBe('/var/dash');
    expect(config.outboxDirectory).toBe('/var/dash/outbox');
    expect(config.toolServersDirectory).toBe('/var/dash/tool-servers');
  });

  it('puts the directory under an absolute XDG_STATE_HOME', () => {
    const config = HooksConfig.fromEnvironment({ XDG_STATE_HOME: '/xdg' });

    expect(config.stateDirectory).toBe('/xdg/dash');
  });

  it('falls back to ~/.local/state/dash when neither is set', () => {
    expect(HooksConfig.fromEnvironment({}).stateDirectory).toBe(
      defaultDirectory,
    );
  });

  it('ignores a relative DASH_STATE_DIR', () => {
    const config = HooksConfig.fromEnvironment({
      DASH_STATE_DIR: './state',
      XDG_STATE_HOME: '/xdg',
    });

    expect(config.stateDirectory).toBe('/xdg/dash');
  });

  it('ignores a relative XDG_STATE_HOME', () => {
    const config = HooksConfig.fromEnvironment({ XDG_STATE_HOME: 'state' });

    expect(config.stateDirectory).toBe(defaultDirectory);
  });
});

describe('HooksConfig.fromEnvironment flight-rules marker folders', () => {
  it('reads the markers folder from an absolute FLIGHT_RULES_HOME', () => {
    const config = HooksConfig.fromEnvironment({
      FLIGHT_RULES_HOME: '/fr',
    });

    expect(config.flightRulesMarkersDirectory).toBe(
      path.join('/fr', 'missions', 'markers'),
    );
  });

  it('ignores a relative FLIGHT_RULES_HOME', () => {
    const config = HooksConfig.fromEnvironment({
      FLIGHT_RULES_HOME: 'fr',
    });

    expect(config.flightRulesMarkersDirectory).toBe(
      path.join(homedir(), '.flight-rules', 'missions', 'markers'),
    );
  });

  it('defaults the markers folder to ~/.flight-rules', () => {
    expect(HooksConfig.fromEnvironment({}).flightRulesMarkersDirectory).toBe(
      path.join(homedir(), '.flight-rules', 'missions', 'markers'),
    );
  });

  it('finds the older folder under an absolute XDG_STATE_HOME', () => {
    const config = HooksConfig.fromEnvironment({ XDG_STATE_HOME: '/xdg' });

    expect(config.flightRulesLegacyMarkersDirectory).toBe(
      path.join('/xdg', 'flight-rules', 'missions'),
    );
  });

  it('finds the older folder under ~/.local/state without XDG_STATE_HOME', () => {
    expect(
      HooksConfig.fromEnvironment({}).flightRulesLegacyMarkersDirectory,
    ).toBe(path.join(homedir(), '.local', 'state', 'flight-rules', 'missions'));
  });
});

describe('HooksConfig.fromEnvironment with a relative HOME', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('builds, and reads no flight-rules marker folder', () => {
    vi.stubEnv('HOME', 'relative-home');

    const config = HooksConfig.fromEnvironment({
      DASH_STATE_DIR: '/var/dash',
      AGENTIC_STATE_DIR: '/var/mailbox',
    });

    expect(config.flightRulesMarkersDirectory).toBeUndefined();
    expect(config.flightRulesLegacyMarkersDirectory).toBeUndefined();
  });
});

describe('HooksConfig.fromEnvironment outbox retention', () => {
  it.each([
    ['3', 3],
    ['abc', 7],
    ['0', 7],
    ['-2', 7],
    [undefined, 7],
  ])('reads DASH_OUTBOX_RETENTION_DAYS=%s as %i days', (value, days) => {
    const config = HooksConfig.fromEnvironment({
      DASH_STATE_DIR: '/var/dash',
      DASH_OUTBOX_RETENTION_DAYS: value,
    });

    expect(config.outboxRetentionDays).toBe(days);
  });
});

describe('HooksConfig.fromEnvironment mailbox root', () => {
  it('uses an absolute AGENTIC_STATE_DIR as is', () => {
    const config = HooksConfig.fromEnvironment({
      AGENTIC_STATE_DIR: '/var/agentic',
      XDG_STATE_HOME: '/xdg',
    });

    expect(config.mailboxRoot).toBe('/var/agentic');
  });

  it('puts the root under an absolute XDG_STATE_HOME and ignores DASH_STATE_DIR', () => {
    const config = HooksConfig.fromEnvironment({
      DASH_STATE_DIR: '/var/dash',
      XDG_STATE_HOME: '/xdg',
    });

    expect(config.mailboxRoot).toBe('/xdg/agentic');
  });

  it('falls back to ~/.local/state/agentic', () => {
    expect(HooksConfig.fromEnvironment({}).mailboxRoot).toBe(
      path.join(homedir(), '.local', 'state', 'agentic'),
    );
  });
});

describe('HooksConfig.missionMemoryDirectory', () => {
  it('follows an absolute DASH_STATE_DIR', () => {
    const config = HooksConfig.fromEnvironment({
      DASH_STATE_DIR: '/var/dash',
      XDG_STATE_HOME: '/xdg',
    });

    expect(config.missionMemoryDirectory).toBe('/var/dash/mission-memory');
  });

  it('follows an absolute XDG_STATE_HOME', () => {
    const config = HooksConfig.fromEnvironment({ XDG_STATE_HOME: '/xdg' });

    expect(config.missionMemoryDirectory).toBe('/xdg/dash/mission-memory');
  });

  it('falls back to ~/.local/state/dash/mission-memory', () => {
    expect(HooksConfig.fromEnvironment({}).missionMemoryDirectory).toBe(
      path.join(defaultDirectory, 'mission-memory'),
    );
  });
});

describe('HooksConfig.logPathFromEnvironment', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('finds hooks.log even when no mailbox root can be worked out', () => {
    expect(
      HooksConfig.logPathFromEnvironment({
        DASH_STATE_DIR: '/var/dash',
        HOME: 'relative-home',
      }),
    ).toBe('/var/dash/hooks.log');
  });

  it('gives nothing when the state directory is not absolute', () => {
    vi.stubEnv('HOME', 'relative-home');

    expect(HooksConfig.logPathFromEnvironment({})).toBeUndefined();
  });
});

describe('HooksConfig.fromEnvironment task id', () => {
  it('reads DASH_TASK_ID', () => {
    expect(HooksConfig.fromEnvironment({ DASH_TASK_ID: 'task-1' }).taskId).toBe(
      'task-1',
    );
  });

  it.each([{}, { DASH_TASK_ID: '' }, { DASH_TASK_ID: 'x'.repeat(257) }])(
    'has no task id for %j',
    (environment) => {
      expect(HooksConfig.fromEnvironment(environment).taskId).toBeUndefined();
    },
  );
});

describe('HooksConfig.fromEnvironment task sandbox', () => {
  it('reads DASH_TASK_SANDBOX', () => {
    expect(
      HooksConfig.fromEnvironment({ DASH_TASK_SANDBOX: 'container' }).sandbox,
    ).toBe('container');
  });

  it.each([
    {},
    { DASH_TASK_SANDBOX: '' },
    { DASH_TASK_SANDBOX: 'x'.repeat(65) },
  ])('has no sandbox for %j', (environment) => {
    expect(HooksConfig.fromEnvironment(environment).sandbox).toBeUndefined();
  });
});
