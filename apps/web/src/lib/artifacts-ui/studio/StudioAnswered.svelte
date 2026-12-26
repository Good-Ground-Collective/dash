<script lang="ts">
  import { onMount } from 'svelte';
  import type { PersonName } from '#lib/api/people/person-name-contracts.ts';
  import { StudioAnsweredWording } from '#lib/artifacts/studio/studio-answered-wording.ts';
  import { ClockRefresh } from '#lib/clock/clock-refresh.ts';
  import { NeedsYouPanelLink } from '#lib/needs-you/needs-you-panel-link.ts';
  import type { QuestionClosedState } from '#lib/questions/answering/question-answer-contracts.ts';

  /** What a question's Studio link shows once the question has closed: how it ended, who answered it and when, what was chosen, and the way to Home. */
  let {
    closed,
    answeredBy,
    viewerId,
    answeredAt,
    closedAt,
  }: {
    closed: QuestionClosedState;
    /** Who answered it in Dash, `null` when nobody is named. */
    answeredBy: PersonName | null;
    viewerId: string | null;
    /** When a person answered it, `null` when none did. */
    answeredAt: string | null;
    /** When it stopped waiting. */
    closedAt: string | null;
  } = $props();

  let now = $state(new Date());

  let by = $derived(
    StudioAnsweredWording.answeredBy({ closed, answeredBy, viewerId }),
  );
  let line = $derived(
    StudioAnsweredWording.line({ closed, answeredBy, viewerId }),
  );
  let when = $derived(
    StudioAnsweredWording.when({ answeredAt, closedAt, now }),
  );
  let chosen = $derived(StudioAnsweredWording.chosen(closed));

  onMount(() =>
    new ClockRefresh({
      refresh: () => {
        now = new Date();
      },
    }).start(),
  );
</script>

<section class="answered" data-part="studio-answered">
  <h1>{StudioAnsweredWording.heading(closed)}</h1>
  <p class="line">{line}</p>

  {#if by !== null || when !== null || chosen !== ''}
    <dl>
      {#if by !== null}
        <dt>{StudioAnsweredWording.BY_LABEL}</dt>
        <dd>{by}</dd>
      {/if}
      {#if when !== null}
        <dt>{StudioAnsweredWording.WHEN_LABEL}</dt>
        <dd>{when}</dd>
      {/if}
      {#if chosen !== ''}
        <dt>{StudioAnsweredWording.CHOSEN_LABEL}</dt>
        <dd>{chosen}</dd>
      {/if}
    </dl>
  {/if}

  <a class="home" href={NeedsYouPanelLink.href()}>
    {StudioAnsweredWording.HOME_LINK}
  </a>
</section>

<style>
  .answered {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    max-width: 40rem;
    margin: 0 auto;
  }

  h1 {
    font-size: var(--font-size-lg);
    font-weight: var(--font-weight-semibold);
  }

  .line {
    color: var(--ink-muted);
  }

  dl {
    display: grid;
    grid-template-columns: max-content 1fr;
    gap: var(--space-2) var(--space-4);
    padding: var(--space-4);
    border: var(--border-divider) solid var(--line-divider);
    border-radius: var(--radius-control);
    background: var(--surface);
  }

  dt {
    color: var(--ink-muted);
  }

  dd {
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .home {
    align-self: flex-start;
    min-height: var(--touch-target);
    color: var(--ink);
    font-weight: var(--font-weight-medium);
  }
</style>
