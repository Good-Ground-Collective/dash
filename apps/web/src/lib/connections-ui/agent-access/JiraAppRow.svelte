<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import IdentityRow from '#lib/agent-profiles-ui/IdentityRow.svelte';
  import type { JiraAgentSite } from '#lib/api/jira-agent-access/jira-agent-access-contracts.ts';
  import { JiraAgentStandings } from '#lib/connections/agent-access/jira-agent-standings.ts';
  import JiraLoginDetails from '#lib/connections-ui/agent-access/JiraLoginDetails.svelte';
  import ConfirmDialog from '#lib/dialogs-ui/ConfirmDialog.svelte';

  let {
    site,
    installUrl,
    manageable,
    busy,
    refusal,
    onconnect,
    ondisconnect,
  }: {
    site: JiraAgentSite;
    installUrl: string | null;
    manageable: boolean;
    busy: boolean;
    refusal: string | null;
    /** Connects the app, or checks a connected one again. */
    onconnect: () => void;
    ondisconnect: () => void;
  } = $props();

  const standing = $derived(JiraAgentStandings.app(site));
  const connection = $derived(site.app.connection);
  const installLink = $derived(
    site.siteConnected && !site.app.installed ? installUrl : null,
  );
  const checkable = $derived(
    site.siteConnected && (connection?.missingPermissions.length ?? 0) > 0,
  );
</script>

<IdentityRow
  name="Dash app"
  icon="jira"
  tone={standing.pill.tone}
  status={standing.pill.label}
>
  {#snippet details()}
    <JiraLoginDetails {standing} />
  {/snippet}
  {#snippet actions()}
    {#if manageable}
      {#if connection === null && site.siteConnected && site.app.installed}
        <button
          class="auth-button small"
          type="button"
          disabled={busy}
          onclick={onconnect}
        >
          Connect<span class="visually-hidden">
            the Dash app to {site.site}
          </span>
        </button>
      {/if}
      {#if installLink !== null}
        <a
          class="auth-button quiet small"
          href={installLink}
          target="_blank"
          rel="noreferrer"
        >
          Install<span class="visually-hidden">
            the Dash app on {site.site} (opens Atlassian)
          </span>
        </a>
      {/if}
      {#if checkable}
        <button
          class="auth-button quiet small"
          type="button"
          disabled={busy}
          onclick={onconnect}
        >
          Check again<span class="visually-hidden">
            the Dash app on {site.site}
          </span>
        </button>
      {/if}
      {#if connection !== null}
        <ConfirmDialog
          triggerLabel="Disconnect"
          triggerAriaLabel="Disconnect the Dash app from {site.site}"
          title="Disconnect the Dash app from {site.site}?"
          confirmLabel="Disconnect"
          disabled={busy}
          onConfirm={ondisconnect}
        />
      {/if}
    {/if}
  {/snippet}

  {#if refusal !== null}
    <p class="auth-error" role="alert">{refusal}</p>
  {/if}
</IdentityRow>

<style>
  a {
    text-decoration: none;
  }
</style>
