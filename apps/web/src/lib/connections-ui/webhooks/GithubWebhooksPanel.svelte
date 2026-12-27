<script lang="ts">
  import { WebhookStates } from '#lib/connections/webhooks/webhook-states.ts';
  import WebhookRow from '#lib/connections-ui/webhooks/WebhookRow.svelte';
  import WebhooksPanel from '#lib/connections-ui/webhooks/WebhooksPanel.svelte';
  import type { GithubWebhookState } from '#lib/connections/webhooks/github-webhook-state.ts';

  let { state }: { state: GithubWebhookState } = $props();
</script>

<WebhooksPanel>
  {#if state.status === 'failed'}
    <p class="muted" data-part="webhooks-unavailable">Unavailable</p>
  {:else}
    {@const { appUrl, lastDeliveryAt } = state.webhook}
    <ul class="list" data-part="webhook-list" aria-label="GitHub webhooks">
      <WebhookRow
        pill={lastDeliveryAt === null
          ? WebhookStates.noDeliveries()
          : WebhookStates.receiving()}
        name="GitHub App"
        detail={lastDeliveryAt === null
          ? null
          : WebhookStates.lastDelivery(lastDeliveryAt)}
      >
        {#snippet action()}
          <a
            class="link"
            data-part="webhook-app-settings"
            href={appUrl}
            target="_blank"
            rel="noreferrer"
          >
            App settings
            <svg
              data-part="webhook-icon"
              viewBox="0 0 24 24"
              width="16"
              height="16"
              fill="currentColor"
              aria-hidden="true"
            >
              <path
                d="M14 3h7v7l-2.5-2.5-7 7-2.5-2.5 7-7zM4 6h6v3H7v8h8v-3h3v6H4z"
              />
            </svg>
          </a>
        {/snippet}
      </WebhookRow>
    </ul>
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

  .link {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    min-height: var(--touch-target);
    color: var(--ink-muted);
    font-size: var(--font-size-sm);
  }

  .link:hover {
    color: var(--ink);
  }
</style>
