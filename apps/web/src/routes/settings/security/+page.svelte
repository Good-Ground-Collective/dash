<script lang="ts">
  import PasskeysPanel from '#lib/auth-ui/PasskeysPanel.svelte';
  import RecoveryCodesPanel from '#lib/auth-ui/RecoveryCodesPanel.svelte';
  import SettingsPageTitle from '#lib/settings-ui/SettingsPageTitle.svelte';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
</script>

<SettingsPageTitle title="Security" />

<PasskeysPanel passkeys={data.passkeys} />

<RecoveryCodesPanel status={data.recoveryCodes} />
