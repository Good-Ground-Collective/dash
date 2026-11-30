import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import { SpriteArtwork } from '#lib/sprites/sprite-artwork.ts';
import { spriteStates } from '#lib/sprites/sprite-state.ts';
import AgentSprite from '#lib/sprites-ui/AgentSprite.svelte';

type SpriteProps = Parameters<typeof AgentSprite>[1];

const pinned = [
  { name: 'rook', harness: 'claude-code' },
  { name: 'juno', harness: 'claude-code' },
  { name: 'atlas', harness: 'codex' },
  { name: 'pixel', harness: 'codex' },
  { name: 'rook', harness: 'other-harness' },
];

describe('SpriteArtwork', () => {
  it('picks the family from the harness', () => {
    const family = (harness: string): string =>
      new SpriteArtwork({ name: 'rook', harness, hue: 'teal', state: 'idle' })
        .family;
    expect(family('claude-code')).toBe('robot');
    expect(family('codex')).toBe('invader');
    expect(family('something-else')).toBe('robot');
  });

  it('takes its colours from the hue tokens', () => {
    const artwork = new SpriteArtwork({
      name: 'rook',
      harness: 'codex',
      hue: 'amber',
      state: 'idle',
    });
    expect(artwork.backgroundColour).toBe('var(--char-amber-bg)');
    expect(artwork.foregroundColour).toBe('var(--char-amber-fg)');
  });

  it('names every state in its label', () => {
    const words = {
      working: 'working',
      idle: 'idle',
      'needs-you': 'needs you',
      lost: 'lost',
    };
    for (const state of spriteStates) {
      const { label } = new SpriteArtwork({
        name: 'rook',
        harness: 'claude-code',
        hue: 'blue',
        state,
      });
      expect(label).toBe(`Claude Code agent sprite for rook, ${words[state]}`);
    }
  });
});

class RenderedSprite {
  static markup(props: SpriteProps): string {
    return render(AgentSprite, { props }).body;
  }
}

const markup = RenderedSprite.markup;

describe('AgentSprite', () => {
  it('renders byte-identical SVG for the same name, harness and hue', () => {
    const props: SpriteProps = {
      name: 'rook',
      harness: 'claude-code',
      hue: 'blue',
    };
    expect(markup(props)).toBe(markup({ ...props }));
  });

  it('pins the SVG drawn for several names', () => {
    const drawn = Object.fromEntries(
      pinned.map(({ name, harness }) => [
        `${name}/${harness}`,
        markup({ name, harness, hue: 'violet', state: 'idle' }),
      ]),
    );
    expect(drawn).toMatchSnapshot();
  });

  it('is crisp at every size', () => {
    for (const size of [24, 32, 48, 96]) {
      const svg = markup({ name: 'rook', harness: 'codex', hue: 'rose', size });
      expect(svg).toContain('shape-rendering="crispEdges"');
      expect(svg).toContain(`width="${size}"`);
      expect(svg).toContain(`height="${size}"`);
    }
  });

  it('draws a foreground lid under each eye so a blink shows', () => {
    const svg = markup({ name: 'rook', harness: 'claude-code', hue: 'blue' });
    const lid = /<path class="lid[^"]*" d="([^"]+)"/u.exec(svg);
    const eye = /<path class="eye[^"]*" d="([^"]+)"/u.exec(svg);
    expect(lid?.[1]).toBeTruthy();
    expect(lid?.[1]).toBe(eye?.[1]);
    expect(lid?.index).toBeLessThan(eye?.index ?? 0);
  });

  it('draws colours only through theme tokens', () => {
    const svg = markup({ name: 'rook', harness: 'codex', hue: 'amber' });
    expect(svg).toContain('--sprite-bg: var(--char-amber-bg)');
    expect(svg).toContain('--sprite-fg: var(--char-amber-fg)');
    expect(svg).not.toMatch(/#[\da-f]{3,8}\b|rgb\(/iu);
  });
});

describe('AgentSprite states', () => {
  it('carries an accessible name that includes its state', () => {
    for (const state of spriteStates) {
      const svg = markup({
        name: 'rook',
        harness: 'codex',
        hue: 'blue',
        state,
      });
      expect(svg).toContain('role="img"');
      expect(svg).toMatch(/aria-label="Codex agent sprite for rook, [^"]+"/u);
      expect(svg).toContain(`data-state="${state}"`);
    }
  });

  it('draws the ring only when the agent needs you', () => {
    for (const state of spriteStates) {
      const svg = markup({
        name: 'rook',
        harness: 'codex',
        hue: 'blue',
        state,
      });
      expect(/class="ring[ "]/u.test(svg)).toBe(state === 'needs-you');
    }
  });

  it('moves only a working or needs-you sprite that was asked to animate', () => {
    const motion = (props: Partial<SpriteProps>): string | null =>
      /data-motion="([^"]+)"/u.exec(
        markup({ name: 'rook', harness: 'codex', hue: 'blue', ...props }),
      )?.[1] ?? null;
    expect(motion({ state: 'working', animate: true })).toBe('on');
    expect(motion({ state: 'needs-you', animate: true })).toBe('on');
    expect(motion({ state: 'working', animate: false })).toBe('off');
    expect(motion({ state: 'working' })).toBe('off');
    expect(motion({ state: 'idle', animate: true })).toBe('off');
    expect(motion({ state: 'lost', animate: true })).toBe('off');
  });
});
