<script lang="ts">
  import { API_BASE_URL } from '$app/env/public';
  import { HttpReviewBots } from '#lib/api/review-bots/review-bots.ts';
  import ReviewBotsPanel from '#lib/review-bots-ui/ReviewBotsPanel.svelte';
  import SettingsPageTitle from '#lib/settings-ui/SettingsPageTitle.svelte';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();

  const client = HttpReviewBots.inBrowser({ baseUrl: API_BASE_URL });
</script>

<SettingsPageTitle title="Review bots" />

<ReviewBotsPanel github={data.github} {client} />
