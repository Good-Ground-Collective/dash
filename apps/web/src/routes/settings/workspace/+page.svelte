<script lang="ts">
  import { API_BASE_URL } from '$app/env/public';
  import { HttpWorkspaceAdministration } from '#lib/api/workspaces/workspace-administration.ts';
  import SettingsPageTitle from '#lib/settings-ui/SettingsPageTitle.svelte';
  import DeleteWorkspaceSection from '#lib/workspaces-ui/DeleteWorkspaceSection.svelte';
  import WorkspaceNameSection from '#lib/workspaces-ui/WorkspaceNameSection.svelte';
  import { ActiveWorkspace } from '#lib/workspaces/active-workspace.ts';
  import {
    SettingsWorkspaceChange,
    type WorkspaceChange,
  } from '#lib/workspaces/workspace-change.ts';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();

  const changes: WorkspaceChange = new SettingsWorkspaceChange({
    workspaces: HttpWorkspaceAdministration.inBrowser({
      baseUrl: API_BASE_URL,
    }),
  });

  const active = $derived(ActiveWorkspace.of(data.workspaces));
</script>

<SettingsPageTitle title="General" />

{#if data.workspaces === null}
  <p class="panel muted" role="status">Workspace is unavailable</p>
{:else if active === null}
  <p class="panel muted" role="status">No active workspace</p>
{:else}
  {#key active.id}
    <WorkspaceNameSection
      workspace={active}
      canRename={ActiveWorkspace.permits(data.workspaces, 'workspace:rename')}
      {changes}
    />
    <DeleteWorkspaceSection
      workspace={active}
      workspaces={data.workspaces}
      canDelete={ActiveWorkspace.permits(data.workspaces, 'workspace:delete')}
      {changes}
    />
  {/key}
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
</style>
