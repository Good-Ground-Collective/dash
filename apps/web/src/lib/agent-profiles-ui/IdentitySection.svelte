<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import { enhance } from '$app/forms';
  import AgentPanel from '#lib/agent-profiles-ui/AgentPanel.svelte';
  import GithubAppConnectForm from '#lib/agent-profiles-ui/GithubAppConnectForm.svelte';
  import IdentityRow from '#lib/agent-profiles-ui/IdentityRow.svelte';
  import JiraIdentityRows from '#lib/agent-profiles-ui/JiraIdentityRows.svelte';
  import { PendingSaveSvelte } from '#lib/agent-profiles/pending-save.svelte.ts';
  import type { AgentGithubApp } from '#lib/api/agent-profiles/agent-profile-contracts.ts';
  import type { JiraAgentAccessState } from '#lib/connections/agent-access/jira-agent-access-flow.ts';
  import ConfirmDialog from '#lib/dialogs-ui/ConfirmDialog.svelte';
  import type { AgentIdentityResult } from '#lib/server/agents/agent-identity-action.ts';
  import { getConnectionManagement } from '#lib/workspaces/connection-management-context.ts';

  let {
    app,
    jira,
    result,
  }: {
    app: AgentGithubApp | null;
    jira: JiraAgentAccessState;
    /** What the last identity form answered, or `null`. */
    result: AgentIdentityResult['identity'] | null;
  } = $props();

  const management = getConnectionManagement();
  const disconnecting = new PendingSaveSvelte();
  let disconnectForm: HTMLFormElement | undefined = $state();
  let open = $state(false);
  /** The answer already on the page when the form was opened, which the form doesn't repeat. */
  let seen: AgentIdentityResult['identity'] | null = $state.raw(null);

  const connectRefusal = $derived(
    result !== seen && result?.intent === 'connect' ? result : null,
  );
  const standing = $derived.by(() => {
    if (app === null) {
      return { tone: 'neutral', status: 'Not connected' } as const;
    }
    return app.broken === null
      ? ({ tone: 'ok', status: 'Connected' } as const)
      : ({ tone: 'bad', status: 'Broken' } as const);
  });

  const openForm = (): void => {
    seen = result;
    open = true;
  };
</script>

<AgentPanel label="Identity" title="Identity">
  <ul class="identities">
    <IdentityRow name="GitHub App" icon="github" {...standing}>
      {#snippet details()}
        {#if app !== null}
          <span>{app.botLogin}</span>
          <span class="muted">{app.slug}</span>
          <span class="muted">Installation {app.installationId}</span>
        {/if}
      {/snippet}
      {#snippet actions()}
        {#if management.allowed}
          {#if app === null}
            {#if !open}
              <button
                class="auth-button small"
                type="button"
                onclick={openForm}
              >
                Connect
              </button>
            {/if}
          {:else}
            <button
              class="auth-button quiet small"
              type="button"
              onclick={openForm}
            >
              Replace
            </button>
            <ConfirmDialog
              triggerLabel="Disconnect"
              triggerAriaLabel="Disconnect"
              title="Disconnect {app.botLogin}?"
              confirmLabel="Disconnect"
              cancelLabel="Cancel"
              disabled={disconnecting.busy}
              onConfirm={() => disconnectForm?.requestSubmit()}
            />
          {/if}
        {/if}
      {/snippet}

      {#if open}
        <GithubAppConnectForm
          {app}
          refusal={connectRefusal}
          onClose={() => (open = false)}
        />
      {/if}
      {#if result?.intent === 'disconnect' && result.message !== null}
        <p class="auth-error" role="alert">{result.message}</p>
      {/if}
    </IdentityRow>
    <JiraIdentityRows {jira} manageable={management.allowed} />
  </ul>
</AgentPanel>

<form
  bind:this={disconnectForm}
  method="POST"
  action="?/disconnectGithubApp"
  use:enhance={disconnecting.submit}
  hidden
></form>

<style>
  .identities {
    display: grid;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .identities > :global(li + li) {
    border-top: var(--border-hairline) solid var(--line);
  }

  .muted {
    color: var(--ink-muted);
    font-size: var(--font-size-sm);
  }
</style>
