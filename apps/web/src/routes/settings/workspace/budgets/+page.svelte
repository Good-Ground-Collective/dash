<script lang="ts">
  import { API_BASE_URL } from '$app/env/public';
  import { HttpWorkspaceSettings } from '#lib/api/workspaces/workspace-settings.ts';
  import SettingsPageTitle from '#lib/settings-ui/SettingsPageTitle.svelte';
  import { ActiveWorkspace } from '#lib/workspaces/active-workspace.ts';
  import WorkspaceSettingsPanel from '#lib/workspaces-ui/settings/WorkspaceSettingsPanel.svelte';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();

  const client = HttpWorkspaceSettings.inBrowser({ baseUrl: API_BASE_URL });
  const canEdit = $derived(
    ActiveWorkspace.permits(data.workspaces, 'settings:edit'),
  );
</script>

<SettingsPageTitle title="Budgets" />

<WorkspaceSettingsPanel {client} {canEdit} />
