<script lang="ts">
  import { API_BASE_URL } from '$app/env/public';
  import { HttpNeedsYouDiagnostics } from '#lib/api/needs-you-diagnostics/needs-you-diagnostics.ts';
  import NeedsYouDiagnosticsPanel from '#lib/needs-you-diagnostics-ui/NeedsYouDiagnosticsPanel.svelte';
  import SettingsPageTitle from '#lib/settings-ui/SettingsPageTitle.svelte';

  const client = HttpNeedsYouDiagnostics.inBrowser({
    baseUrl: API_BASE_URL,
  });
</script>

<SettingsPageTitle title="Needs you diagnostics" />

<NeedsYouDiagnosticsPanel {client} />
