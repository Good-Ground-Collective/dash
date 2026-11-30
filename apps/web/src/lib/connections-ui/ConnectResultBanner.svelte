<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import type { ConnectResult } from '#lib/connections/connect-results.ts';

  let { result }: { result: ConnectResult | null } = $props();
</script>

<div role="status" class="result-region">
  {#if result !== null && result.tone !== 'bad'}
    <p class="banner {result.tone}">{result.message}</p>
  {/if}
</div>
<div role="alert" class="result-region">
  {#if result?.tone === 'bad'}
    <p class="auth-error">{result.message}</p>
  {/if}
</div>

<style>
  .result-region:empty {
    display: none;
  }

  .banner {
    padding: var(--space-2) var(--space-3);
    border-radius: var(--radius-control);
    font-size: var(--font-size-sm);
  }

  .banner.ok {
    background: var(--ok-surface);
    color: var(--ok);
  }

  .banner.info {
    border: var(--border-hairline) solid var(--line);
    background: var(--bg);
    color: var(--ink);
  }
</style>
