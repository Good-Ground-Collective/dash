<script lang="ts">
  import { enhance } from '$app/forms';
  import type { HarnessUpdateControl } from '#lib/benches/harnesses/bench-harness-view.ts';
  import BenchUpdateDialog from '#lib/benches-ui/BenchUpdateDialog.svelte';
  import HarnessUpdateStatusLine from '#lib/benches-ui/HarnessUpdateStatusLine.svelte';

  let {
    benchId,
    actionId,
    trigger,
    title,
    description,
    confirm,
    control,
    message = null,
  }: {
    benchId: string;
    /** The update the bench is asked for: `bench-daemon` or `claude-plugins`. */
    actionId: string;
    trigger: string;
    title: string;
    description: string;
    confirm: string;
    control: HarnessUpdateControl | null;
    /** Why Mission Control didn't take the update asked for. */
    message?: string | null;
  } = $props();

  let form: HTMLFormElement | undefined = $state();
</script>

<div class="action" data-action={actionId}>
  <form method="POST" action="?/update" use:enhance bind:this={form}>
    <input type="hidden" name="benchId" value={benchId} />
    <input type="hidden" name="harnessId" value={actionId} />
  </form>

  <BenchUpdateDialog
    {trigger}
    {title}
    {description}
    {confirm}
    disabled={control === null || !control.canRequest}
    onConfirm={() => form?.requestSubmit()}
  />

  {#if control?.update}
    <HarnessUpdateStatusLine update={control.update} />
  {/if}

  {#if message !== null}
    <p class="refusal auth-error" role="alert">{message}</p>
  {/if}
</div>

<style>
  .action {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2) var(--space-3);
  }

  .refusal {
    flex: 1 1 100%;
    margin: 0;
    font-size: var(--font-size-xs);
  }
</style>
