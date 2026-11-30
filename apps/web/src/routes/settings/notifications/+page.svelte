<script lang="ts">
  import { API_BASE_URL } from '$app/env/public';
  import { RegisteredPushOptIn } from '#lib/push/push-opt-in.ts';
  import NotificationsPanel from '#lib/push-ui/NotificationsPanel.svelte';
  import SettingsPageTitle from '#lib/settings-ui/SettingsPageTitle.svelte';

  const optIn = RegisteredPushOptIn.inBrowser({ baseUrl: API_BASE_URL });
</script>

<SettingsPageTitle title="Notifications" />

<NotificationsPanel {optIn} />
