<script lang="ts">
  import { onMount } from 'svelte';
  import { invalidateAll } from '$app/navigation';
  import type { LiveReconnector } from '#lib/live/live-event-stream.ts';
  import { PullStartContextReader } from '#lib/shell/pull-start-context-reader.ts';
  import {
    PullToRefreshGesture,
    type PullPhase,
  } from '#lib/shell/pull-to-refresh-gesture.ts';
  import { StandaloneDisplay } from '#lib/shell/standalone-display.ts';

  let { live }: { live: LiveReconnector } = $props();

  const gesture = new PullToRefreshGesture();
  let phase = $state<PullPhase>('idle');
  let distance = $state(0);
  let progress = $state(0);
  let tracking = $state(false);
  let installed = $state(false);

  function sync(): void {
    phase = gesture.phase;
    distance = gesture.distance;
    progress = gesture.progress;
  }

  async function refresh(): Promise<void> {
    live.reconnect();
    try {
      await invalidateAll();
    } finally {
      gesture.settle();
      sync();
    }
  }

  onMount(() => {
    if (!StandaloneDisplay.isActive({ win: window })) return;
    installed = true;

    const previousOverscroll = document.body.style.overscrollBehaviorY;
    document.body.style.overscrollBehaviorY = 'contain';

    const onStart = (event: TouchEvent): void => {
      const touch = event.touches[0];
      if (event.touches.length !== 1 || touch === undefined) {
        gesture.cancel();
        tracking = false;
        sync();
        return;
      }
      tracking = gesture.begin({
        y: touch.clientY,
        context: PullStartContextReader.read({
          target: event.target,
          doc: document,
        }),
      });
      sync();
    };
    const onMove = (event: TouchEvent): void => {
      const touch = event.touches[0];
      if (touch === undefined) return;
      gesture.move(touch.clientY);
      tracking = gesture.phase === 'pulling' || gesture.phase === 'armed';
      sync();
    };
    const onEnd = (): void => {
      if (!tracking) return;
      tracking = false;
      const outcome = gesture.end();
      sync();
      if (outcome === 'refresh') void refresh();
    };
    const onCancel = (): void => {
      tracking = false;
      gesture.cancel();
      sync();
    };

    window.addEventListener('touchstart', onStart, { passive: true });
    window.addEventListener('touchmove', onMove, { passive: true });
    window.addEventListener('touchend', onEnd, { passive: true });
    window.addEventListener('touchcancel', onCancel, { passive: true });
    return () => {
      document.body.style.overscrollBehaviorY = previousOverscroll;
      window.removeEventListener('touchstart', onStart);
      window.removeEventListener('touchmove', onMove);
      window.removeEventListener('touchend', onEnd);
      window.removeEventListener('touchcancel', onCancel);
    };
  });

  const visible = $derived(phase !== 'idle');
</script>

{#if installed}
  <div class="announcer" role="status" aria-live="polite">
    {#if phase === 'refreshing'}
      <span class="visually-hidden">Refreshing</span>
    {/if}
  </div>
{/if}

<div
  class="indicator"
  class:visible
  class:dragging={tracking}
  data-phase={phase}
  aria-hidden="true"
  style:--pull-offset="{distance}px"
  style:--pull-progress={progress}
>
  <span class="spinner"></span>
</div>

<style>
  .announcer {
    position: absolute;
    width: 0;
    height: 0;
    overflow: hidden;
  }

  .indicator {
    position: fixed;
    top: calc(env(safe-area-inset-top) + var(--space-2));
    left: 50%;
    z-index: 30;
    display: grid;
    place-items: center;
    width: var(--touch-target);
    height: var(--touch-target);
    margin-left: calc(var(--touch-target) / -2);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-pill);
    background: var(--surface);
    box-shadow: var(--shadow-float);
    pointer-events: none;
    opacity: 0;
    transform: translateY(calc(var(--pull-offset) - var(--touch-target)));
    transition:
      transform 0.2s ease,
      opacity 0.2s ease;
  }

  .indicator.visible {
    opacity: var(--pull-progress);
  }

  .indicator[data-phase='refreshing'] {
    opacity: 1;
  }

  .indicator.dragging {
    transition: none;
  }

  .spinner {
    width: var(--space-5);
    height: var(--space-5);
    border: 2px solid var(--ink);
    border-top-color: transparent;
    border-radius: var(--radius-pill);
    transform: rotate(calc(var(--pull-progress) * 270deg));
  }

  @media (width >= 73rem) {
    .indicator {
      left: calc(50% + var(--sidebar-width, 0rem) / 2);
    }
  }

  @media (prefers-reduced-motion: no-preference) {
    .indicator[data-phase='refreshing'] .spinner {
      animation: spin 0.8s linear infinite;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .indicator {
      transition: none;
    }
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
</style>
