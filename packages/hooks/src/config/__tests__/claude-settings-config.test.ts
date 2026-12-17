import { homedir } from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { ClaudeSettingsConfig } from '#src/config/claude-settings-config.js';

describe('ClaudeSettingsConfig.fromEnvironment', () => {
  it('reads the settings folder and the project folder from the environment', () => {
    const config = ClaudeSettingsConfig.fromEnvironment({
      CLAUDE_CONFIG_DIR: '/scratch/claude',
      CLAUDE_PROJECT_DIR: '/scratch/project',
    });

    expect(config.userDirectory).toBe('/scratch/claude');
    expect(config.projectDirectory).toBe('/scratch/project');
  });

  it('uses ~/.claude and no project folder when the environment names none', () => {
    const config = ClaudeSettingsConfig.fromEnvironment({});

    expect(config.userDirectory).toBe(path.join(homedir(), '.claude'));
    expect(config.projectDirectory).toBeUndefined();
  });

  it.each([
    ['is relative', 'claude'],
    ['is empty', ''],
  ])('ignores folders that are not absolute when one %s', (_case, value) => {
    const config = ClaudeSettingsConfig.fromEnvironment({
      CLAUDE_CONFIG_DIR: value,
      CLAUDE_PROJECT_DIR: value,
    });

    expect(config.userDirectory).toBe(path.join(homedir(), '.claude'));
    expect(config.projectDirectory).toBeUndefined();
  });
});

describe('ClaudeSettingsConfig.files', () => {
  const config = new ClaudeSettingsConfig({
    userDirectory: '/scratch/claude',
    projectDirectory: '/scratch/project',
  });

  it('lists the person’s, the project’s and the local settings in the order they override each other', () => {
    expect(config.files('/scratch/elsewhere')).toEqual([
      '/scratch/claude/settings.json',
      '/scratch/project/.claude/settings.json',
      '/scratch/project/.claude/settings.local.json',
    ]);
  });

  it('uses the working folder as the project when the environment names none', () => {
    expect(
      new ClaudeSettingsConfig({ userDirectory: '/scratch/claude' }).files(
        '/scratch/work',
      ),
    ).toEqual([
      '/scratch/claude/settings.json',
      '/scratch/work/.claude/settings.json',
      '/scratch/work/.claude/settings.local.json',
    ]);
  });

  it('lists only the person’s file when no project folder is known', () => {
    expect(
      new ClaudeSettingsConfig({ userDirectory: '/scratch/claude' }).files(
        undefined,
      ),
    ).toEqual(['/scratch/claude/settings.json']);
  });
});
