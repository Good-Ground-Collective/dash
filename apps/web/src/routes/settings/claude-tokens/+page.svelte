<script lang="ts">
  import { invalidateAll } from '$app/navigation';
  import { API_BASE_URL } from '$app/env/public';
  import {
    ClaudeTokenChange,
    type ClaudeTokenOutcome,
  } from '#lib/agent-profiles/claude-token-change.ts';
  import AddClaudeTokenForm from '#lib/agent-profiles-ui/AddClaudeTokenForm.svelte';
  import ClaudeTokenRow from '#lib/agent-profiles-ui/ClaudeTokenRow.svelte';
  import { HttpClaudeTokens } from '#lib/api/claude-tokens/claude-tokens.ts';
  import SettingsPageTitle from '#lib/settings-ui/SettingsPageTitle.svelte';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();

  const claudeTokens = HttpClaudeTokens.inBrowser({ baseUrl: API_BASE_URL });

  let busy = $state(false);
  let refused = $state(false);

  let unavailable = $derived(
    refused || data.claudeTokens.status === 'unavailable',
  );

  const change = async (
    attempt: () => Promise<ClaudeTokenOutcome>,
  ): Promise<ClaudeTokenOutcome> => {
    busy = true;
    const outcome = await attempt();
    if (outcome.kind === 'saved') await invalidateAll();
    if (outcome.kind === 'unavailable') refused = true;
    busy = false;
    return outcome;
  };
</script>

<SettingsPageTitle title="Claude tokens" />

{#if unavailable}
  <p class="panel muted" role="status">Claude tokens are unavailable.</p>
{:else if data.claudeTokens.status !== 'loaded'}
  <p class="panel muted">
    Mission Control didn’t send your Claude tokens. Reload to try again.
  </p>
{:else}
  <AddClaudeTokenForm
    {busy}
    onAdd={(input) =>
      change(() =>
        ClaudeTokenChange.add(input.label, () => claudeTokens.add(input)),
      )}
  />
  {#if data.claudeTokens.tokens.length === 0}
    <p class="panel muted">No tokens</p>
  {:else}
    <ul class="tokens" aria-label="Claude tokens">
      {#each data.claudeTokens.tokens as token (token.id)}
        <ClaudeTokenRow
          {token}
          {busy}
          onRename={(label) =>
            change(() =>
              ClaudeTokenChange.rename(label, () =>
                claudeTokens.rename({ id: token.id, label }),
              ),
            )}
          onReplace={(value) =>
            change(() =>
              ClaudeTokenChange.replace(() =>
                claudeTokens.replaceValue({ id: token.id, token: value }),
              ),
            )}
          onRemove={() =>
            change(() =>
              ClaudeTokenChange.remove(() =>
                claudeTokens.remove({ id: token.id }),
              ),
            )}
        />
      {/each}
    </ul>
  {/if}
{/if}

<style>
  .panel {
    padding: var(--density-panel);
    background: var(--surface);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-panel);
    box-shadow: var(--shadow-panel);
  }

  .muted {
    color: var(--ink-muted);
  }

  .tokens {
    display: grid;
    gap: var(--space-4);
    margin: 0;
    padding: 0;
    list-style: none;
  }
</style>
