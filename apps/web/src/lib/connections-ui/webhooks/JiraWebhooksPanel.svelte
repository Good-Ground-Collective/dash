<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import { untrack } from 'svelte';
  import { API_BASE_URL } from '$app/env/public';
  import type { JiraSite } from '#lib/api/jira-sites/jira-site-contracts.ts';
  import { HttpJiraSites } from '#lib/api/jira-sites/jira-sites.ts';
  import {
    JiraWebhookFlow,
    type JiraWebhookRow,
  } from '#lib/connections/webhooks/jira-webhook-flow.ts';
  import JiraWebhookSiteRow from '#lib/connections-ui/webhooks/JiraWebhookSiteRow.svelte';
  import WebhooksPanel from '#lib/connections-ui/webhooks/WebhooksPanel.svelte';

  let { sites, unlisted }: { sites: JiraSite[] | null; unlisted: boolean } =
    $props();

  const flow = new JiraWebhookFlow({
    webhooks: HttpJiraSites.inBrowser({ baseUrl: API_BASE_URL }),
  });

  /** By site id, `null` while the first read is under way. */
  let rows = $state<Record<string, JiraWebhookRow | null>>({});

  let shown = $derived(
    (sites ?? []).flatMap((site) => {
      const row = rows[site.id];
      return row?.kind === 'shown' ? [{ site, row }] : [];
    }),
  );

  let checking = $derived(
    !unlisted && (sites === null || sites.some(({ id }) => !rows[id])),
  );

  $effect(() => {
    const listed = sites ?? [];
    untrack(() => {
      for (const { id } of listed) {
        if (id in rows) continue;
        rows[id] = null;
        void flow.read({ siteId: id }).then((row) => {
          rows[id] = row;
        });
      }
    });
  });
</script>

<WebhooksPanel>
  {#if unlisted && sites === null}
    <p class="muted" data-part="webhooks-unavailable">Unavailable</p>
  {:else if shown.length > 0}
    <ul class="list" data-part="webhook-list" aria-label="Jira webhooks">
      {#each shown as { site, row } (site.id)}
        <JiraWebhookSiteRow
          {site}
          {row}
          {flow}
          onchanged={(next) => {
            rows[site.id] = next;
          }}
        />
      {/each}
    </ul>
  {:else if checking}
    <p class="muted" data-part="webhooks-checking" role="status">
      Checking for webhooks…
    </p>
  {:else}
    <p class="muted" data-part="webhooks-empty">No sites yet</p>
  {/if}
</WebhooksPanel>

<style>
  .muted {
    color: var(--ink-muted);
  }

  .list {
    margin: 0;
    padding: 0;
    list-style: none;
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
  }
</style>
