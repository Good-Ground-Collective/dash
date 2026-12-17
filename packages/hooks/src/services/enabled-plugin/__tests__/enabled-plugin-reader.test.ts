import { chmod } from 'node:fs/promises';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { RedirectScenario } from '#src/__tests__/support/redirect-scenario/redirect-scenario.js';
import { EnabledPluginReader } from '#src/services/enabled-plugin/enabled-plugin-reader.js';

let scenario: RedirectScenario;

beforeEach(async () => {
  scenario = new RedirectScenario();
  await scenario.setUp();
});

afterEach(async () => {
  await scenario.remove();
});

class FlightRulesCheck {
  static run(workingDirectory = scenario.workspace): Promise<boolean> {
    return new EnabledPluginReader({
      settings: scenario.settings(),
      log: scenario.log,
    }).isEnabled({ name: 'flight-rules', workingDirectory });
  }
}

describe('EnabledPluginReader.isEnabled finding the plugin', () => {
  it('is false when no settings file exists, and logs nothing', async () => {
    expect(await FlightRulesCheck.run()).toBe(false);
    expect(scenario.log.failures).toEqual([]);
  });

  it('finds the plugin from any marketplace in the person’s settings', async () => {
    await scenario.writeSettings('user', {
      enabledPlugins: { 'flight-rules@some-marketplace': true },
    });

    expect(await FlightRulesCheck.run()).toBe(true);
  });

  it.each([['project'], ['local']] as const)(
    'finds the plugin in the %s settings',
    async (which) => {
      await scenario.writeSettings(which, {
        enabledPlugins: { 'flight-rules@other': true },
      });

      expect(await FlightRulesCheck.run()).toBe(true);
    },
  );

  it('does not take another plugin whose name begins the same way', async () => {
    await scenario.writeSettings('user', {
      enabledPlugins: {
        'flight-rules-extras@market': true,
        'flight-rules': true,
        'flight-rules@market': false,
      },
    });

    expect(await FlightRulesCheck.run()).toBe(false);
  });
});

describe('EnabledPluginReader.isEnabled combining files', () => {
  it('lets a later file override an earlier one key by key', async () => {
    await scenario.writeSettings('user', {
      enabledPlugins: { 'flight-rules@market': true, 'other@market': true },
    });
    await scenario.writeSettings('project', {
      enabledPlugins: { 'flight-rules@market': false },
    });

    expect(await FlightRulesCheck.run()).toBe(false);

    await scenario.writeSettings('local', {
      enabledPlugins: { 'flight-rules@market': true },
    });

    expect(await FlightRulesCheck.run()).toBe(true);
  });

  it('keeps a plugin a later file does not mention', async () => {
    await scenario.writeSettings('user', {
      enabledPlugins: { 'flight-rules@market': true },
    });
    await scenario.writeSettings('project', {
      enabledPlugins: { 'other@market': true },
    });

    expect(await FlightRulesCheck.run()).toBe(true);
  });

  it('reads the project’s settings from the working folder given', async () => {
    await scenario.writeSettings('project', {
      enabledPlugins: { 'flight-rules@market': true },
    });

    expect(await FlightRulesCheck.run('/nonexistent-folder')).toBe(false);
  });
});

describe('EnabledPluginReader.isEnabled with a file it cannot use', () => {
  it.each([
    ['not JSON', 'oops'],
    ['not an object', '[]'],
    ['an enabledPlugins that is not an object', '{"enabledPlugins":3}'],
  ])(
    'is false and logs one failure when a file is %s, whatever the other files say',
    async (_case, text) => {
      await scenario.writeSettings('user', {
        enabledPlugins: { 'flight-rules@market': true },
      });
      await scenario.writeSettingsText('project', text);

      expect(await FlightRulesCheck.run()).toBe(false);
      expect(scenario.log.failures.map(({ event }) => event)).toEqual([
        'enabled-plugins',
      ]);
    },
  );

  it('is false and logs one failure when a file cannot be read', async () => {
    await scenario.writeSettings('user', {
      enabledPlugins: { 'flight-rules@market': true },
    });
    await chmod(path.join(scenario.claudeDirectory, 'settings.json'), 0o000);

    expect(await FlightRulesCheck.run()).toBe(false);
    expect(scenario.log.failures.map(({ event }) => event)).toEqual([
      'enabled-plugins',
    ]);
  });
});
