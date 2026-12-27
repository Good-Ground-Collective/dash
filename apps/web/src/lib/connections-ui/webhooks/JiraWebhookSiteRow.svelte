<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import type {
    JiraSite,
    JiraSiteWebhook,
  } from '#lib/api/jira-sites/jira-site-contracts.ts';
  import type { PillState } from '#lib/connections/connection-states.ts';
  import type {
    JiraWebhookFlow,
    JiraWebhookRow,
  } from '#lib/connections/webhooks/jira-webhook-flow.ts';
  import { WebhookStates } from '#lib/connections/webhooks/webhook-states.ts';
  import WebhookRow from '#lib/connections-ui/webhooks/WebhookRow.svelte';
  import { getConnectionManagement } from '#lib/workspaces/connection-management-context.ts';

  let {
    site,
    row,
    flow,
    onchanged,
  }: {
    site: JiraSite;
    row: Extract<JiraWebhookRow, { kind: 'shown' }>;
    flow: JiraWebhookFlow;
    onchanged: (row: JiraWebhookRow) => void;
  } = $props();

  const management = getConnectionManagement();

  let busy = $state(false);

  const stateOf = (webhook: JiraSiteWebhook | null): PillState => {
    if (webhook === null) return { label: 'Unavailable', tone: 'warn' };
    return webhook.registered
      ? WebhookStates.receiving()
      : WebhookStates.notRegistered();
  };

  const detailOf = (webhook: JiraSiteWebhook | null): string | null => {
    if (webhook === null) return null;
    if (!webhook.registered) return 'Polling every 5 min';
    return webhook.lastDeliveryAt === null
      ? 'No deliveries yet'
      : WebhookStates.lastDelivery(webhook.lastDeliveryAt);
  };

  const change = async (webhook: JiraSiteWebhook) => {
    if (busy) return;
    busy = true;
    onchanged(await flow.change({ siteId: site.id, webhook }));
    busy = false;
  };
</script>

<WebhookRow
  pill={row.refusal ?? stateOf(row.webhook)}
  name={site.site}
  detail={detailOf(row.webhook)}
>
  {#snippet action()}
    {@const webhook = row.webhook}
    {#if webhook !== null && management.allowed}
      <button
        class="auth-button quiet"
        data-part="webhook-change"
        type="button"
        disabled={busy}
        aria-busy={busy}
        onclick={() => {
          void change(webhook);
        }}
      >
        <svg
          data-part="webhook-icon"
          viewBox="0 0 24 24"
          width="16"
          height="16"
          fill="currentColor"
          aria-hidden="true"
        >
          {#if webhook.registered}
            <path
              d="M12 4a8 8 0 0 1 6.2 3L21 4.5V12h-7.5l2.6-2.6A5 5 0 0 0 7.3 10.5L4.5 9.4A8 8 0 0 1 12 4zM3 12h7.5l-2.6 2.6a5 5 0 0 0 8.8-1.1l2.8 1.1A8 8 0 0 1 5.8 17L3 19.5z"
            />
          {:else}
            <path d="M10.5 4h3v6.5H20v3h-6.5V20h-3v-6.5H4v-3h6.5z" />
          {/if}
        </svg>
        {#if webhook.registered}
          {busy ? 'Rotating…' : 'Rotate secret'}
        {:else}
          {busy ? 'Registering…' : 'Register'}
        {/if}
        <span class="visually-hidden">{site.site}</span>
      </button>
    {/if}
  {/snippet}
</WebhookRow>
