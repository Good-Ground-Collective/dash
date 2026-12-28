<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import SwitchButton from '#lib/presence-ui/SwitchButton.svelte';
  import { getAwayPreference } from '#lib/presence/away-preference.ts';
  import { AwayWording } from '#lib/presence/away-wording.ts';

  const preference = getAwayPreference();
</script>

<section class="panel" id="away" aria-labelledby="away-title">
  <div class="heading">
    <header>
      <h2 id="away-title">{AwayWording.LABEL}</h2>
      <p id="away-explanation" class="muted">{AwayWording.EXPLANATION}</p>
    </header>
    <SwitchButton
      type="button"
      on={preference.away}
      aria-labelledby="away-title"
      aria-describedby="away-explanation"
      onclick={() => preference.choose(!preference.away)}
    />
  </div>

  {#if preference.failure !== null}
    <p class="auth-error" role="alert">{preference.failure}</p>
  {/if}
</section>

<style>
  .panel {
    display: grid;
    gap: var(--space-4);
    padding: var(--density-panel);
    background: var(--surface);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-panel);
    box-shadow: var(--shadow-panel);
  }

  .heading {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: var(--space-4);
  }

  h2 {
    font-size: var(--font-size-lg);
    font-weight: var(--font-weight-semibold);
  }

  .muted {
    margin-top: var(--space-1);
    color: var(--ink-muted);
  }
</style>
