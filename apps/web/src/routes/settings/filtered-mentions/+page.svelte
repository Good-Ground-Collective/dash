<script lang="ts">
  import { API_BASE_URL } from '$app/env/public';
  import { HttpMentionClassification } from '#lib/api/mentions/mention-classification.ts';
  import FilteredMentionsPanel from '#lib/mentions-ui/FilteredMentionsPanel.svelte';
  import SettingsPageTitle from '#lib/settings-ui/SettingsPageTitle.svelte';

  const client = HttpMentionClassification.inBrowser({
    baseUrl: API_BASE_URL,
  });
</script>

<SettingsPageTitle title="Filtered mentions" />

<FilteredMentionsPanel {client} />
