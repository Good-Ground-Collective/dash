<script lang="ts">
  import type { JiraSite } from '#lib/api/jira-sites/jira-site-contracts.ts';
  import JiraAgentAccessPanel from '#lib/connections-ui/agent-access/JiraAgentAccessPanel.svelte';
  import JiraSitesPanel from '#lib/connections-ui/JiraSitesPanel.svelte';
  import JiraWebhooksPanel from '#lib/connections-ui/webhooks/JiraWebhooksPanel.svelte';
  import SettingsPageTitle from '#lib/settings-ui/SettingsPageTitle.svelte';
  import MappingsPanel from '#lib/tracker-mappings-ui/MappingsPanel.svelte';

  let sites = $state<JiraSite[] | null>(null);
  let unlisted = $state(false);
</script>

<SettingsPageTitle title="Jira">
  {#snippet mark()}
    <svg
      viewBox="0 0 24 24"
      width="24"
      height="24"
      fill="currentColor"
      aria-hidden="true"
    >
      <path
        d="M11.571 11.513H0a5.218 5.218 0 0 0 5.232 5.215h2.13v2.057A5.215 5.215 0 0 0 12.575 24V12.518a1.005 1.005 0 0 0-1.005-1.005zm5.723-5.756H5.736a5.215 5.215 0 0 0 5.215 5.214h2.129v2.058a5.218 5.218 0 0 0 5.215 5.214V6.758a1.001 1.001 0 0 0-1.001-1.001zM23.013 0H11.455a5.215 5.215 0 0 0 5.215 5.215h2.129v2.057A5.215 5.215 0 0 0 24 12.483V1.005A1.001 1.001 0 0 0 23.013 0Z"
      />
    </svg>
  {/snippet}
</SettingsPageTitle>

<JiraSitesPanel bind:sites bind:unlisted />
<JiraAgentAccessPanel {sites} {unlisted} />
<JiraWebhooksPanel {sites} {unlisted} />

<MappingsPanel provider="jira" />
