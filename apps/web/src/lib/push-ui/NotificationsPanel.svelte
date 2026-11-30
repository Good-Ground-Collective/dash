<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import type { PushOptIn, PushOptInStatus } from '#lib/push/push-opt-in.ts';
  import { PushWording } from '#lib/push/push-wording.ts';

  let { optIn }: { optIn: PushOptIn } = $props();

  let status = $state<PushOptInStatus | null>(null);
  let busy = $state(false);
  let error = $state<string | null>(null);

  let unavailable = $derived(
    status === null ? null : PushWording.unavailable(status),
  );

  const refresh = async (): Promise<void> => {
    try {
      status = await optIn.status();
    } catch (cause) {
      error = PushWording.explain(cause);
      status = 'unsupported';
    }
  };

  const change = async (action: () => Promise<void>): Promise<void> => {
    busy = true;
    error = null;
    try {
      await action();
    } catch (cause) {
      error = PushWording.explain(cause);
    } finally {
      busy = false;
      await refresh();
    }
  };

  $effect(() => {
    void refresh();
  });
</script>

<section class="panel" id="notifications" aria-labelledby="notifications-title">
  <header>
    <h2 id="notifications-title">Notifications</h2>
    <p class="muted">
      When an agent asks you a question, Dash sends a notification to each
      browser you turn this on in, and opening it takes you to Needs you.
    </p>
  </header>

  {#if error}
    <p class="auth-error" role="alert">{error}</p>
  {/if}

  {#if status === null}
    <p class="muted">Checking this browser…</p>
  {:else if unavailable !== null}
    <p class="auth-notice" role="status">{unavailable}</p>
  {:else}
    <div class="state">
      <p class="status" role="status">
        {status === 'on'
          ? 'Notifications are on in this browser.'
          : 'Notifications are off in this browser.'}
      </p>
      {#if status === 'on'}
        <button
          class="auth-button quiet"
          disabled={busy}
          onclick={() => change(() => optIn.turnOff())}
        >
          Turn off notifications
        </button>
      {:else}
        <button
          class="auth-button"
          disabled={busy}
          onclick={() => change(() => optIn.turnOn())}
        >
          Turn on notifications
        </button>
      {/if}
    </div>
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
</style>
