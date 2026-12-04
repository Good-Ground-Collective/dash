<script lang="ts">
  import { API_BASE_URL } from '$app/env/public';
  import { HttpMentionClassification } from '#lib/api/mentions/mention-classification.ts';
  import { HttpReviewPicks } from '#lib/api/review-picks/review-picks.ts';
  import BriefingSpendPanel from '#lib/briefing-ui/BriefingSpendPanel.svelte';
  import MentionSpendPanel from '#lib/mentions-ui/MentionSpendPanel.svelte';
  import ReviewPicksSpendPanel from '#lib/review-picks-ui/ReviewPicksSpendPanel.svelte';
  import SettingsPageTitle from '#lib/settings-ui/SettingsPageTitle.svelte';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();

  const mentions = HttpMentionClassification.inBrowser({
    baseUrl: API_BASE_URL,
  });

  const reviewPicks = HttpReviewPicks.inBrowser({ baseUrl: API_BASE_URL });
</script>

<SettingsPageTitle title="Briefing spend" />

<BriefingSpendPanel briefing={data.briefing} />

<MentionSpendPanel client={mentions} />

<ReviewPicksSpendPanel client={reviewPicks} />
