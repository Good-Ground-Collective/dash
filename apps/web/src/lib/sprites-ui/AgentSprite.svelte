<script lang="ts">
  import { prefersReducedMotion } from 'svelte/motion';
  import type { CharacterHue } from '#lib/theme/character-hue.ts';
  import { SpriteArtwork } from '#lib/sprites/sprite-artwork.ts';
  import { SpriteMotion } from '#lib/sprites/sprite-motion.ts';
  import type { SpriteState } from '#lib/sprites/sprite-state.ts';

  let {
    name,
    harness,
    hue,
    state = 'idle',
    size = 32,
    animate = false,
  }: {
    /** The agent's name, which decides its shape. */
    name: string;
    /** Decides the family: `claude-code` draws robots, `codex` invaders, anything else robots. */
    harness: string;
    hue: CharacterHue;
    state?: SpriteState;
    /** Pixels, square. Scales evenly at 32, 48 and 96; 24 is 1.5 px per unit of the 16-unit viewBox. */
    size?: number;
    /** Lets a working agent blink and bob and a needs-you ring pulse. Off on surfaces where motion would distract. */
    animate?: boolean;
  } = $props();

  let artwork = $derived(new SpriteArtwork({ name, harness, hue, state }));
  let moving = $derived(
    SpriteMotion.isMoving({
      state,
      animate,
      reducedMotion: prefersReducedMotion.current,
    }),
  );
</script>

<svg
  class="sprite"
  viewBox="0 0 16 16"
  width={size}
  height={size}
  shape-rendering="crispEdges"
  role="img"
  aria-label={artwork.label}
  data-family={artwork.family}
  data-state={state}
  data-motion={moving ? 'on' : 'off'}
  data-hue={hue}
  style:--sprite-bg={artwork.backgroundColour}
  style:--sprite-fg={artwork.foregroundColour}
>
  <rect class="tile" x="1" y="1" width="14" height="14" />
  <g transform="translate(1 1)">
    <path class="body" d={artwork.grid.pathFor('body')} />
    <path class="lid" d={artwork.grid.pathFor('eye')} />
    <path class="eye" d={artwork.grid.pathFor('eye')} />
    <path class="mouth" d={artwork.grid.pathFor('mouth')} />
  </g>
  {#if state === 'needs-you'}
    <rect class="ring" x="0.5" y="0.5" width="15" height="15" />
  {/if}
</svg>

<style>
  .sprite {
    display: inline-block;
    flex: none;
    shape-rendering: crispedges;
  }

  .tile {
    fill: var(--sprite-bg);
  }

  .body,
  .lid {
    fill: var(--sprite-fg);
  }

  .eye,
  .mouth {
    fill: var(--sprite-bg);
  }

  .ring {
    fill: none;
    stroke: var(--sprite-fg);
    stroke-width: 1;
  }

  .sprite[data-state='lost'] {
    filter: grayscale(1);
    opacity: 0.75;
  }

  @media (prefers-reduced-motion: no-preference) {
    .sprite[data-motion='on'][data-state='working'] {
      animation: bob 1.2s steps(1, end) infinite;
    }

    .sprite[data-motion='on'][data-state='working'] .eye {
      transform-box: fill-box;
      transform-origin: center;
      animation: blink 3.6s steps(1, end) infinite;
    }

    .sprite[data-motion='on'][data-state='needs-you'] .ring {
      animation: pulse 1.4s ease-in-out infinite;
    }
  }

  @keyframes bob {
    50% {
      transform: translateY(1px);
    }
  }

  @keyframes blink {
    92%,
    96% {
      transform: scaleY(0.15);
    }
  }

  @keyframes pulse {
    50% {
      opacity: 0.25;
    }
  }
</style>
