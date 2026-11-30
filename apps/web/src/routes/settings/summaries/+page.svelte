<script lang="ts">
  import { API_BASE_URL } from '$app/env/public';
  import { HttpSummarySettings } from '#lib/api/summaries/summary-settings.ts';
  import SettingsPageTitle from '#lib/settings-ui/SettingsPageTitle.svelte';
  import SessionSummariesPanel from '#lib/summaries-ui/SessionSummariesPanel.svelte';

  const client = HttpSummarySettings.inBrowser({ baseUrl: API_BASE_URL });
</script>

<SettingsPageTitle title="Session summaries" />

<SessionSummariesPanel {client} />
