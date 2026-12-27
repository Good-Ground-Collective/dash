<script lang="ts">
  import GithubConnectionsPanel from '#lib/connections-ui/GithubConnectionsPanel.svelte';
  import GithubMark from '#lib/connections-ui/GithubMark.svelte';
  import GithubWebhooksPanel from '#lib/connections-ui/webhooks/GithubWebhooksPanel.svelte';
  import SettingsPageTitle from '#lib/settings-ui/SettingsPageTitle.svelte';
  import MappingsPanel from '#lib/tracker-mappings-ui/MappingsPanel.svelte';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
</script>

<SettingsPageTitle title="GitHub">
  {#snippet mark()}
    <GithubMark size={24} />
  {/snippet}
</SettingsPageTitle>

<GithubConnectionsPanel github={data.github} />
<GithubWebhooksPanel state={data.webhook} />

<MappingsPanel provider="github" />
