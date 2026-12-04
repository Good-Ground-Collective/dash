<script lang="ts">
  import type { ReviewPicksBudgetReport } from '#lib/api/review-picks/review-picks-contracts.ts';
  import type { ReviewPicksClient } from '#lib/api/review-picks/review-picks.ts';
  import { ReviewPicksSpendWording } from '#lib/review-picks/review-picks-spend-wording.ts';

  let { client }: { client: Pick<ReviewPicksClient, 'readBudget'> } = $props();

  let report = $state<ReviewPicksBudgetReport | null>(null);
  let failed = $state(false);

  let notice = $derived(
    report === null ? null : ReviewPicksSpendWording.pausedNotice(report),
  );

  $effect(() => {
    client.readBudget().then(
      (read) => {
        report = read;
        failed = false;
      },
      () => {
        failed = true;
      },
    );
  });
</script>

{#if failed}
  <p class="spend muted">{ReviewPicksSpendWording.unavailable()}</p>
{:else if report !== null}
  <section class="spend" aria-label="Read these lines spend">
    <p class="readout">{ReviewPicksSpendWording.spendReadout(report)}</p>
    {#if report.configured}
      <p class="muted note">{ReviewPicksSpendWording.spendEstimateNote()}</p>
    {/if}
    {#if notice !== null}
      <p class="auth-notice" role="status">{notice}</p>
    {/if}
  </section>
{/if}

<style>
  .spend {
    display: grid;
    gap: var(--space-1);
    padding: 0 var(--density-row-inline);
    font-size: var(--font-size-sm);
  }

  .muted {
    color: var(--ink-muted);
  }
</style>
