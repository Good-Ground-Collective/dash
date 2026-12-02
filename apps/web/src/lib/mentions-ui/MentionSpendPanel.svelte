<script lang="ts">
  import type { MentionClassificationReport } from '#lib/api/mentions/mention-contracts.ts';
  import type { MentionClassificationClient } from '#lib/api/mentions/mention-classification.ts';
  import { MentionWording } from '#lib/mentions/mention-wording.ts';

  let { client }: { client: MentionClassificationClient } = $props();

  let report = $state<MentionClassificationReport | null>(null);
  let failed = $state(false);

  let notice = $derived(
    report === null ? null : MentionWording.stoppedNotice(report),
  );

  $effect(() => {
    client.readReport().then(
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
  <p class="spend muted">{MentionWording.unavailable()}</p>
{:else if report !== null}
  <section class="spend" aria-label="Mention spend">
    {#if report.configured}
      <p class="readout">{MentionWording.spendReadout(report.budget)}</p>
      <p class="muted note">{MentionWording.spendEstimateNote()}</p>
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
