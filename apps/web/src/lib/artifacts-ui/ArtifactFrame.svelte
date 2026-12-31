<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { ARTIFACT_ORIGIN } from '$app/env/public';
  import { ArtifactFrameUrl } from '#lib/artifacts/artifact-frame-url.ts';
  import { ArtifactsWording } from '#lib/artifacts/artifacts-wording.ts';
  import type { ArtifactTextAnchor } from '#lib/artifacts/passages/artifact-text-anchor.ts';
  import type { PinReport } from '#lib/artifacts/frame-reports/frame-reports.svelte.ts';
  import {
    type ArtifactAnchor,
    type ArtifactEvent,
    type ArtifactPinsMessage,
    type ArtifactTextPinsMessage,
    artifactMessages,
  } from '#lib/artifacts/artifact-messages.ts';
  import { getThemeContext } from '#lib/theme/theme-context.ts';

  /** One variant of an artifact version, live in a sandboxed frame on the artifact origin. The agent's HTML runs without Dash's cookies and without network access, and can only propose: `onselect` and `oncomment` carry what it proposes, `onescape` says Escape was pressed inside it, which Dash's own controls show and a person sends. For comments, `picker` turns the frame's picker on, which reports the element a person picks as `onpicked`; `pins` are the comments the frame draws as numbered pins, which it answers with `onpinsresolved` and reports a click on as `onpin`; and `focusPin` scrolls the frame to a pin. A document's frame also reports the text a person selects as `ontextselected` and says when it is no longer selected as `ontextcleared`; `textPins` are the passages it marks, which it answers with `ontextpinsresolved`; and a new `clearSelection` tick drops the selection in it. Messages count only when they come from this frame's window with its nonce, so another window can't speak for it. The frame follows Dash's theme and mode as they change. When its address can't be built, a line stands in for the frame and the reason goes to the console, so one bad frame doesn't take down the page around it. */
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
    picker = false,
    pins = [],
    focusPin = null,
    textPins = [],
    clearSelection = 0,
    onloaded,
    onclosed,
    onpicked,
    onpinsresolved,
    onpin,
    ontextselected,
    ontextcleared,
    ontextpinsresolved,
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
    picker?: boolean;
    /** The comments the frame is asked to pin. */
    pins?: ArtifactPinsMessage['pins'];
    /** The pin to scroll the frame to. A new `tick` scrolls to it again. */
    focusPin?: { number: number; tick: number } | null;
    /** The passages of a document the frame is asked to mark. */
    textPins?: ArtifactTextPinsMessage['pins'];
    /** Changes each time the frame's text selection should be dropped. */
    clearSelection?: number;
    /** The frame's document finished loading, so what it reported about pins is out of date. Runs on every load, as when the width changes the address. */
    onloaded?: () => void;
    /** The frame left the screen, so what it reported about pins no longer stands for anything shown. */
    onclosed?: () => void;
    onpicked?: (anchor: ArtifactAnchor) => void;
    onpinsresolved?: (report: PinReport) => void;
    onpin?: (number: number) => void;
    /** The person selected a passage: its text anchor, and its box in the frame's viewport. */
    ontextselected?: (selected: {
      textAnchor: ArtifactTextAnchor;
      box: { x: number; y: number; width: number; height: number };
    }) => void;
    /** Nothing is selected in the frame now. */
    ontextcleared?: () => void;
    ontextpinsresolved?: (report: PinReport) => void;
  } = $props();

  const theme = getThemeContext();

  let nonce = $state<string | null>(null);
  let frame = $state<HTMLIFrameElement | null>(null);
  let height = $state(0);
  let loads = $state(0);
  let focusedTick = untrack(() => focusPin?.tick ?? 0);
  let clearedTick = untrack(() => clearSelection);

  let address = $derived(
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
  let src = $derived(address?.url ?? null);
  let refusal = $derived(address?.refusal ?? null);

  $effect(() => {
    if (refusal !== null) console.warn(refusal);
  });

  onMount(() => {
    nonce = crypto.randomUUID();
    return () => onclosed?.();
  });

  $effect(() => {
    const message = artifactMessages.theme(theme.current);
    frame?.contentWindow?.postMessage(message, '*');
  });

  $effect(() => {
    if (loads > 0)
      frame?.contentWindow?.postMessage(artifactMessages.picker(picker), '*');
  });

  $effect(() => {
    if (loads > 0)
      frame?.contentWindow?.postMessage(artifactMessages.pins(pins), '*');
  });

  $effect(() => {
    if (loads > 0)
      frame?.contentWindow?.postMessage(
        artifactMessages.textPins(textPins),
        '*',
      );
  });

  $effect(() => {
    const tick = clearSelection;
    if (loads === 0 || tick === clearedTick) return;
    clearedTick = tick;
    frame?.contentWindow?.postMessage(artifactMessages.clearSelection(), '*');
  });

  $effect(() => {
    const request = focusPin;
    if (loads === 0 || request === null || request.tick === focusedTick) return;
    focusedTick = request.tick;
    frame?.contentWindow?.postMessage(
      artifactMessages.focus(request.number),
      '*',
    );
  });

  function onLoad(): void {
    loads += 1;
    onloaded?.();
  }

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
    } else if (event.type === 'picked') {
      onpicked?.(event.anchor);
    } else if (event.type === 'pins-resolved') {
      onpinsresolved?.({
        attached: event.attached,
        detached: event.detached,
      });
    } else if (event.type === 'pin') {
      onpin?.(event.number);
    } else if (event.type === 'text-selected') {
      ontextselected?.({ textAnchor: event.textAnchor, box: event.box });
    } else if (event.type === 'text-selection-cleared') {
      ontextcleared?.();
    } else if (event.type === 'text-pins-resolved') {
      ontextpinsresolved?.({
        attached: event.attached,
        detached: event.detached,
      });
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
    onload={onLoad}
    style:max-width={width === null ? null : `${width}px`}
    style:height={fill || height === 0 ? null : `${height}px`}
  ></iframe>
{:else if refusal !== null}
  <p class="missing">{ArtifactsWording.FRAME_UNAVAILABLE}</p>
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

  .missing {
    padding: var(--space-4);
    color: var(--ink-muted);
    font-size: var(--font-size-sm);
  }
</style>
