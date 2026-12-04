<script lang="ts">
  import { API_BASE_URL } from '$app/env/public';
  import { HttpTicketLinks } from '#lib/api/ticket-links/ticket-links.ts';
  import SettingsPageTitle from '#lib/settings-ui/SettingsPageTitle.svelte';
  import TicketLinksPanel from '#lib/ticket-links-ui/TicketLinksPanel.svelte';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();

  const client = HttpTicketLinks.inBrowser({ baseUrl: API_BASE_URL });
</script>

<SettingsPageTitle title="Ticket links" />

<TicketLinksPanel github={data.github} {client} />
