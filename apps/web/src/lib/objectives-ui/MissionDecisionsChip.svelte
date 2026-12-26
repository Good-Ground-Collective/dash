<script lang="ts">
  import { MissionDecisionsAnchor } from '#lib/objectives/mission-chat/mission-decisions-anchor.ts';
  import { MissionDecisionsWording } from '#lib/objectives/mission-chat/mission-decisions-wording.ts';
  import SolidIcon from '#lib/shell/SolidIcon.svelte';

  /** On a narrow screen, where the sidebar sits under the chat, says decisions wait and jumps. */
  let { count }: { count: number } = $props();

  function jump(event: MouseEvent): void {
    event.preventDefault();
    MissionDecisionsAnchor.reveal(document);
  }
</script>

{#if count > 0}
  <a
    href="#{MissionDecisionsAnchor.PANEL_ID}"
    data-part="mission-decisions-chip"
    onclick={jump}
  >
    <SolidIcon name="needsYou" />
    {MissionDecisionsWording.waiting(count)}
  </a>
{/if}

<style>
  a {
    display: inline-flex;
    justify-self: start;
    align-items: center;
    gap: var(--space-2);
    min-height: var(--touch-target);
    padding: 0 var(--space-4);
    border: var(--border-hairline) solid var(--warn);
    border-radius: var(--radius-pill);
    background: var(--warn-surface);
    color: var(--warn);
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-semibold);
    text-decoration: none;
  }

  @media (width >= 40rem) {
    a {
      display: none;
    }
  }
</style>
