<script lang="ts">
  import type { Snippet } from 'svelte';

  /**
   * The Mission tab's places. On a narrow screen they read in one column: strip, chat, sidebar,
   * panel. Wider, the sidebar sits right of the chat and the panel under it.
   */
  let {
    jump,
    strip,
    chat,
    sidebar,
    panel,
  }: {
    /** Leads the column on a narrow screen; it takes no place where it hides itself. */
    jump?: Snippet | undefined;
    strip?: Snippet | undefined;
    /** `strip` and `chat` come together: a mission with no chat has neither. */
    chat?: Snippet | undefined;
    sidebar: Snippet;
    panel: Snippet;
  } = $props();
</script>

<div class="tab" class:chatting={chat !== undefined} data-part="mission-tab">
  {@render jump?.()}
  {#if strip !== undefined}
    <div class="strip">{@render strip()}</div>
  {/if}
  {#if chat !== undefined}
    <div class="chat">{@render chat()}</div>
  {/if}
  <div class="side" data-part="mission-sidebar">{@render sidebar()}</div>
  <div class="panel" data-slot="mission">{@render panel()}</div>
</div>

<style>
  .tab {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    align-items: start;
    gap: var(--space-4);
    min-width: 0;
  }

  .strip,
  .chat,
  .side,
  .panel {
    min-width: 0;
  }

  .side {
    display: grid;
    gap: var(--space-4);
  }

  .chatting {
    --chat-chrome: 4rem;
  }

  @media (width >= 40rem) {
    .tab {
      grid-template-columns: minmax(0, 1fr) minmax(16rem, 20rem);
      grid-template-areas: 'panel side';
    }

    .chatting {
      grid-template-areas:
        'strip strip'
        'chat side'
        'panel side';
      grid-template-rows: auto auto 1fr;
    }

    .strip {
      grid-area: strip;
    }

    .chat {
      grid-area: chat;
    }

    .side {
      grid-area: side;
    }

    .panel {
      grid-area: panel;
    }
  }
</style>
