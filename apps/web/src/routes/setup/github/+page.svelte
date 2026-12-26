<script lang="ts">
  import PageTitle from '#lib/shell/PageTitle.svelte';
  import '#lib/auth-ui/auth-form.css';
  import { onMount } from 'svelte';
  import { API_BASE_URL } from '$app/env/public';
  import { HttpGithubAccounts } from '#lib/api/github-accounts.ts';
  import AuthCard from '#lib/auth-ui/AuthCard.svelte';
  import type { ConnectResult } from '#lib/connections/connect-results.ts';
  import { ConnectResultFromAddressBar } from '#lib/connections-ui/connect-result-from-address-bar.ts';
  import ConnectGitHub from '#lib/connections-ui/ConnectGitHub.svelte';
  import { getConnectionManagement } from '#lib/workspaces/connection-management-context.ts';

  const accounts = HttpGithubAccounts.inBrowser({ baseUrl: API_BASE_URL });
  const management = getConnectionManagement();

  let card = $state<AuthCard>();
  let result = $state<ConnectResult | null>(null);

  /** Focuses the title so the step is announced, then shows what the trip to GitHub did. The banner fills its live region after mount so it's read out, and leaves the URL so a reload doesn't show it again. */
  const showResultFromAddressBar = (): void => {
    card?.focusTitle();
    ConnectResultFromAddressBar.show((found) => {
      result = found;
    });
  };

  onMount(showResultFromAddressBar);
</script>

<PageTitle title="Connect GitHub" />

<AuthCard
  bind:this={card}
  wide
  step="Connect · optional"
  title="Connect GitHub"
  {...management.allowed
    ? {
        lede: 'Choose which accounts Dash can read. Dash reads through the app and posts the reviews you submit, and you pick the repositories on GitHub.',
      }
    : {}}
>
  <ConnectGitHub {accounts} returnTo="/setup/github" {result} />
  <div class="actions">
    <a class="auth-button" href="/">Continue</a>
    <a class="skip" href="/">Skip for now</a>
  </div>
</AuthCard>

<style>
  .actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3);
  }

  a.auth-button {
    padding: 0 var(--space-5);
    text-decoration: none;
  }

  .skip {
    display: inline-flex;
    align-items: center;
    min-height: var(--touch-target);
    color: var(--ink-muted);
  }
</style>
