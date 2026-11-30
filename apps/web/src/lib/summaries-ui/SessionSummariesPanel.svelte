<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import type { SummarySettings } from '#lib/api/summaries/summary-settings-contracts.ts';
  import type { SummarySettingsClient } from '#lib/api/summaries/summary-settings.ts';
  import { getSummaryPreference } from '#lib/summaries/summary-preference.ts';
  import { SummaryWording } from '#lib/summaries/summary-wording.ts';

  let { client }: { client: SummarySettingsClient } = $props();

  const preference = getSummaryPreference();

  let settings = $state<SummarySettings | null>(null);
  let failed = $state(false);
  let busy = $state(false);

  let notice = $derived(
    settings === null ? null : SummaryWording.stoppedNotice(settings),
  );

  const take = (next: SummarySettings): void => {
    settings = next;
    failed = false;
    preference.set(next.enabled);
  };

  const refresh = async (): Promise<void> => {
    try {
      take(await client.read());
    } catch {
      failed = true;
    }
  };

  const choose = async (enabled: boolean): Promise<void> => {
    busy = true;
    try {
      take(await client.choose({ enabled }));
    } catch {
      failed = true;
    } finally {
      busy = false;
    }
  };

  $effect(() => {
    void refresh();
  });
</script>

<section class="panel" aria-labelledby="summaries-title">
  <header>
    <h2 id="summaries-title">Session summaries</h2>
    <p class="muted">
      When an agent finishes a turn, Dash can write one line about what it said
      and show that line in Needs you and on the Agents page. Your agent’s own
      words are always kept, and they show whenever this is off or no line was
      written. Code blocks are removed and the message is cut short before it is
      sent to OpenAI.
    </p>
  </header>

  {#if failed}
    <p class="auth-error" role="alert">{SummaryWording.unavailable()}</p>
  {/if}

  {#if settings === null}
    {#if !failed}
      <p class="muted">Loading…</p>
    {/if}
  {:else}
    <div class="state">
      <p class="status" role="status">
        {settings.enabled
          ? 'One-line summaries are on.'
          : 'One-line summaries are off.'}
      </p>
      <button
        class="auth-button"
        class:quiet={settings.enabled}
        type="button"
        disabled={busy}
        aria-pressed={settings.enabled}
        onclick={() => choose(!settings?.enabled)}
      >
        {settings.enabled ? 'Turn off summaries' : 'Turn on summaries'}
      </button>
    </div>

    {#if notice !== null}
      <p class="auth-notice" role="status">{notice}</p>
    {/if}

    {#if settings.configured}
      <p class="muted readout">
        {SummaryWording.spendReadout(settings.budget)}
      </p>
    {/if}
  {/if}
</section>

<style>
  .panel {
    display: grid;
    gap: var(--space-4);
    padding: var(--density-panel);
    background: var(--surface);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-panel);
    box-shadow: var(--shadow-panel);
  }

  h2 {
    font-size: var(--font-size-lg);
    font-weight: var(--font-weight-semibold);
  }

  .muted {
    color: var(--ink-muted);
  }

  header .muted {
    margin-top: var(--space-1);
  }

  .state {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
  }

  .status {
    font-weight: var(--font-weight-medium);
  }

  .readout {
    font-size: var(--font-size-sm);
  }
</style>
