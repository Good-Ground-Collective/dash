<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import { enhance } from '$app/forms';
  import { agentProfileNameLimit } from '#lib/api/agent-profiles/agent-profile-contracts.ts';

  let { message }: { message: string | null } = $props();

  let open = $state(false);
  const shown = $derived(open || message !== null);

  const focusOnMount = (input: HTMLInputElement): void => input.focus();
</script>

{#if shown}
  <form class="auth-form" method="POST" action="?/create" use:enhance>
    <div class="auth-field">
      <label for="new-agent-name">Name</label>
      <input
        id="new-agent-name"
        name="name"
        maxlength={agentProfileNameLimit}
        autocomplete="off"
        required
        use:focusOnMount
      />
    </div>
    {#if message !== null}
      <p class="auth-error" role="alert">{message}</p>
    {/if}
    <button class="auth-button create" type="submit">Create agent</button>
  </form>
{:else}
  <button
    class="auth-button create"
    type="button"
    onclick={() => (open = true)}
  >
    New agent
  </button>
{/if}

<style>
  .create {
    justify-self: start;
  }
</style>
