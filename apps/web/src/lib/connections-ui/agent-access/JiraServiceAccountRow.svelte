<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import IdentityRow from '#lib/agent-profiles-ui/IdentityRow.svelte';
  import type { JiraAgentSite } from '#lib/api/jira-agent-access/jira-agent-access-contracts.ts';
  import { JiraAgentStandings } from '#lib/connections/agent-access/jira-agent-standings.ts';
  import JiraLoginDetails from '#lib/connections-ui/agent-access/JiraLoginDetails.svelte';
  import JiraServiceAccountForm from '#lib/connections-ui/agent-access/JiraServiceAccountForm.svelte';
  import ConfirmDialog from '#lib/dialogs-ui/ConfirmDialog.svelte';

  let {
    site,
    manageable,
    busy,
    adding,
    refusal,
    onopen,
    onclose,
    onadd,
    oncheck,
    onremove,
  }: {
    site: JiraAgentSite;
    manageable: boolean;
    busy: boolean;
    /** Whether the form for the client ID and secret is open. */
    adding: boolean;
    refusal: string | null;
    onopen: () => void;
    onclose: () => void;
    onadd: (credentials: { clientId: string; clientSecret: string }) => void;
    oncheck: () => void;
    onremove: () => void;
  } = $props();

  const standing = $derived(JiraAgentStandings.serviceAccount(site));
  const account = $derived(site.serviceAccount);
  const checkable = $derived(
    account !== null &&
      (standing.problem !== null || standing.missing.length > 0),
  );
</script>

<IdentityRow
  name="Service account"
  icon="lock"
  tone={standing.pill.tone}
  status={standing.pill.label}
>
  {#snippet details()}
    {#if account !== null}
      <span>{account.accountName}</span>
    {/if}
    <JiraLoginDetails {standing} />
  {/snippet}
  {#snippet actions()}
    {#if manageable && !adding}
      {#if site.siteConnected}
        <button
          class="auth-button small"
          class:quiet={account !== null}
          type="button"
          disabled={busy}
          onclick={onopen}
        >
          {account === null ? 'Add' : 'Replace'}<span class="visually-hidden">
            the service account on {site.site}
          </span>
        </button>
        {#if checkable}
          <button
            class="auth-button quiet small"
            type="button"
            disabled={busy}
            onclick={oncheck}
          >
            Check again<span class="visually-hidden">
              the service account on {site.site}
            </span>
          </button>
        {/if}
      {/if}
      {#if account !== null}
        <ConfirmDialog
          triggerLabel="Remove"
          triggerAriaLabel="Remove the service account of {site.site}"
          title="Remove the service account of {site.site}?"
          confirmLabel="Remove"
          disabled={busy}
          onConfirm={onremove}
        />
      {/if}
    {/if}
  {/snippet}

  {#if manageable && adding && site.siteConnected}
    <JiraServiceAccountForm
      site={site.site}
      current={account?.clientId ?? null}
      {busy}
      onsend={onadd}
      {onclose}
    />
  {/if}
  {#if refusal !== null}
    <p class="auth-error" role="alert">{refusal}</p>
  {/if}
</IdentityRow>
