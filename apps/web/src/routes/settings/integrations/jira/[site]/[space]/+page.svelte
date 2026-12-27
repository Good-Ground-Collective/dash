<script lang="ts">
  import MappingPage from '#lib/tracker-mappings-ui/MappingPage.svelte';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
</script>

<MappingPage
  state={data.page}
  back={{ label: 'Jira', href: '/settings/integrations/jira' }}
/>
