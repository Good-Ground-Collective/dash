<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import { onMount } from 'svelte';
  import { invalidateAll } from '$app/navigation';
  import { API_BASE_URL } from '$app/env/public';
  import { HttpWorkspaceAdministration } from '#lib/api/workspaces/workspace-administration.ts';
  import { HttpWorkspaces } from '#lib/api/workspaces/workspaces.ts';
  import SettingsPageTitle from '#lib/settings-ui/SettingsPageTitle.svelte';
  import {
    NewWorkspaceCreation,
    type WorkspaceCreation,
  } from '#lib/workspaces/workspace-creation.ts';

  const creation: WorkspaceCreation = new NewWorkspaceCreation({
    administration: HttpWorkspaceAdministration.inBrowser({
      baseUrl: API_BASE_URL,
    }),
    workspaces: HttpWorkspaces.inBrowser({ baseUrl: API_BASE_URL }),
  });

  let name = $state('');
  let busy = $state(false);
  let mounted = $state(false);
  let created = $state<string | null>(null);
  let error = $state<string | null>(null);

  const submit = async (event: SubmitEvent): Promise<void> => {
    event.preventDefault();
    const entered = name.trim();
    if (busy || entered === '') return;
    busy = true;
    error = null;

    const outcome =
      created === null
        ? await creation.create({ name: entered })
        : await creation.switchTo({ workspaceId: created });
    if (outcome.kind === 'switched') {
      window.location.assign('/');
      return;
    }

    if (outcome.kind === 'failed') {
      error = 'Couldn’t create the workspace';
    } else {
      created = outcome.workspaceId;
      error = 'Created, but couldn’t switch to it';
      await invalidateAll();
    }
    busy = false;
  };

  onMount(() => {
    mounted = true;
  });
</script>

<SettingsPageTitle title="New workspace" />

<form class="panel auth-form" onsubmit={submit}>
  <div class="auth-field">
    <label for="new-workspace-name">Name</label>
    <input
      id="new-workspace-name"
      type="text"
      autocomplete="off"
      maxlength="200"
      required
      readonly={created !== null}
      bind:value={name}
    />
  </div>
  {#if error}
    <p class="auth-error" role="alert">{error}</p>
  {/if}
  <div class="actions">
    <button class="auth-button" type="submit" disabled={busy || !mounted}>
      {created === null ? 'Create' : 'Switch'}
    </button>
  </div>
</form>

<style>
  .panel {
    padding: var(--density-panel);
    background: var(--surface);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-panel);
    box-shadow: var(--shadow-panel);
  }

  .actions {
    display: flex;
    justify-content: flex-end;
  }
</style>
