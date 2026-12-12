<script lang="ts">
  import { ChipTones } from '#lib/objectives/chip-tones.ts';
  import type { ObjectiveDetail } from '#lib/objectives/objective-detail.ts';
  import Chip from '#lib/objectives-ui/Chip.svelte';
  import DashFieldLabel from '#lib/objectives-ui/DashFieldLabel.svelte';
  import PersonAvatar from '#lib/people-ui/PersonAvatar.svelte';

  let { detail, titleId }: { detail: ObjectiveDetail; titleId: string } =
    $props();
</script>

<header class="head">
  <a class="back" href="/objectives">← Objectives</a>
  <h1 id={titleId}>{detail.title}</h1>
  <div class="facts">
    {#if detail.priority !== null}
      <Chip
        tone={ChipTones.forPriority(detail.priority.label)}
        dash={detail.priority.fromDash}
      >
        <DashFieldLabel field={detail.priority} />
      </Chip>
    {/if}
    {#if detail.due !== null}
      <Chip tone="neutral" dash={detail.due.fromDash}>
        <DashFieldLabel field={detail.due} />
      </Chip>
    {/if}
    <span class="source" data-part="objective-source">
      {detail.source.label}
    </span>
    {#if detail.profileRead}
      <span class="engineer" data-part="objective-engineer">
        {#if detail.engineer === null}
          No engineer
        {:else}
          <PersonAvatar
            name={detail.engineer.name}
            avatarUrl={detail.engineer.avatarUrl}
            decorative
          />
          {detail.engineer.name}
          {#if detail.engineer.fromIdea}
            <span class="inherited">from the idea</span>
          {/if}
        {/if}
      </span>
    {/if}
    <a class="open" href={detail.href} target="_blank" rel="noreferrer">
      {detail.source.linkOut}<span class="visually-hidden">
        (opens in a new tab)
      </span>
    </a>
  </div>
</header>

<style>
  .head {
    display: grid;
    gap: var(--space-2);
    justify-items: start;
    min-width: 0;
  }

  .back {
    display: inline-flex;
    align-items: center;
    min-height: var(--touch-target);
    color: var(--ink-muted);
  }

  h1 {
    font-family: var(--font-display);
    font-size: var(--font-size-xl);
    font-weight: var(--font-weight-semibold);
    letter-spacing: -0.015em;
    line-height: var(--line-height-tight);
    overflow-wrap: anywhere;
  }

  .facts {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1) var(--space-2);
    font-size: var(--font-size-sm);
  }

  .source {
    color: var(--ink-muted);
  }

  .engineer {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .inherited {
    color: var(--ink-muted);
  }

  .open {
    display: inline-flex;
    align-items: center;
    min-height: var(--touch-target);
    font-weight: var(--font-weight-medium);
    color: var(--ink);
  }
</style>
