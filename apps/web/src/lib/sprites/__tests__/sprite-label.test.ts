import { describe, expect, it } from 'vitest';
import { SpriteLabel } from '#lib/sprites/sprite-label.ts';
import { spriteStates } from '#lib/sprites/sprite-state.ts';

describe('SpriteLabel', () => {
  it('names the harness, the agent and the state', () => {
    expect(
      SpriteLabel.of({
        name: 'rook',
        harness: 'claude-code',
        state: 'needs-you',
      }),
    ).toBe('Claude Code agent sprite for rook, needs you');
    expect(
      SpriteLabel.of({ name: 'juno', harness: 'codex', state: 'lost' }),
    ).toBe('Codex agent sprite for juno, lost');
  });

  it('gives every state its own words', () => {
    const labels = spriteStates.map((state) =>
      SpriteLabel.of({ name: 'rook', harness: 'codex', state }),
    );
    expect(new Set(labels).size).toBe(spriteStates.length);
  });
});
