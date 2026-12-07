<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { ARTIFACT_ORIGIN } from '$app/env/public';
  import { ArtifactFrameUrl } from '#lib/artifacts/artifact-frame-url.ts';
  import {
    type ArtifactEvent,
    artifactMessages,
  } from '#lib/artifacts/artifact-messages.ts';
  import { getThemeContext } from '#lib/theme/theme-context.ts';

  /** One variant of an artifact version, live in a sandboxed frame on the artifact origin. The agent's HTML runs without Dash's cookies and without network access, and can only propose: `onselect` and `oncomment` carry what it proposes, `onescape` says Escape was pressed inside it, which Dash's own controls show and a person sends. Messages count only when they come from this frame's window with its nonce, so another window can't speak for it. The frame follows Dash's theme and mode as they change. */
  let {
    versionId,
    variantKey,
    title,
    width = null,
    fill = false,
    onready,
    onselect,
    oncomment,
    onheight,
    onescape,
  }: {
    versionId: string;
    variantKey: string;
    /** What the frame is called to someone using a screen reader. */
    title: string;
    /** The CSS pixel width the artifact is designed for, so it can lay itself out for it. The frame is no wider than this. Without it, the frame fills its container. */
    width?: number | null;
    /** Whether the frame takes its container's height, leaving a taller document to scroll inside it, instead of growing to the height the document reports. */
    fill?: boolean;
    onready?: () => void;
    onselect?: (optionLabel: string) => void;
    oncomment?: (text: string) => void;
    onheight?: (height: number) => void;
    onescape?: () => void;
  } = $props();

  const theme = getThemeContext();

  let nonce = $state<string | null>(null);
  let frame = $state<HTMLIFrameElement | null>(null);
  let height = $state(0);

  let src = $derived(
    nonce === null
      ? null
      : ArtifactFrameUrl.of({
          origin: ARTIFACT_ORIGIN,
          versionId,
          variantKey,
          preference: untrack(() => theme.current),
          width,
          nonce,
        }),
  );

  onMount(() => {
    nonce = crypto.randomUUID();
  });

  $effect(() => {
    const message = artifactMessages.theme(theme.current);
    frame?.contentWindow?.postMessage(message, '*');
  });

  function receive(event: ArtifactEvent): void {
    if (event.type === 'ready') {
      onready?.();
    } else if (event.type === 'select') {
      onselect?.(event.optionLabel);
    } else if (event.type === 'comment') {
      oncomment?.(event.text);
    } else if (event.type === 'height') {
      height = event.height;
      onheight?.(event.height);
    } else if (event.type === 'key') {
      onescape?.();
    }
  }

  function onMessage(event: MessageEvent): void {
    if (nonce === null) return;
    const received = artifactMessages.read({
      event,
      frame: frame?.contentWindow ?? null,
      nonce,
    });
    if (received !== null) receive(received);
  }
</script>

<svelte:window onmessage={onMessage} />

{#if src !== null}
  <iframe
    bind:this={frame}
    class="frame"
    class:fill
    {src}
    {title}
    sandbox="allow-scripts"
    referrerpolicy="no-referrer"
    style:max-width={width === null ? null : `${width}px`}
    style:height={fill || height === 0 ? null : `${height}px`}
  ></iframe>
{/if}

<style>
  .frame {
    display: block;
    width: 100%;
    min-height: var(--touch-target);
    border: 0;
  }

  .frame.fill {
    height: 100%;
  }
</style>
