<script lang="ts">
  import PageTitle from '#lib/shell/PageTitle.svelte';
  import AgentSprite from '#lib/sprites-ui/AgentSprite.svelte';
  import { characterHueSchema } from '#lib/theme/character-hue.ts';
  import { spriteStates } from '#lib/sprites/sprite-state.ts';

  const hues = characterHueSchema.options;
  const families = [
    { harness: 'claude-code', label: 'Robots · Claude Code' },
    { harness: 'codex', label: 'Invaders · Codex' },
  ] as const;
  const sizes = [24, 32, 48, 96] as const;
  const names = ['rook', 'juno', 'atlas', 'pixel'] as const;
</script>

<PageTitle title="Sprites" />

<section class="sprites" aria-labelledby="sprites-title">
  <header class="intro">
    <h1 id="sprites-title">Agent sprites</h1>
    <p class="muted">
      Each agent’s shape comes from its name and its colour from its hue. Robots
      are Claude Code, invaders are Codex, and any other harness draws a robot.
    </p>
  </header>

  <section class="panel" aria-labelledby="hues-title">
    <h2 id="hues-title">Hues, families and states</h2>
    <p class="muted">Working, idle, needs you, lost.</p>
    <div class="hues">
      {#each hues as hue (hue)}
        <div class="hue" data-hue={hue}>
          <h3>{hue}</h3>
          {#each families as family (family.harness)}
            <div class="row" role="group" aria-label={family.label}>
              {#each spriteStates as state (state)}
                <AgentSprite
                  name="rook"
                  harness={family.harness}
                  {hue}
                  {state}
                  size={48}
                />
              {/each}
            </div>
          {/each}
        </div>
      {/each}
    </div>
  </section>

  <section class="panel" aria-labelledby="sizes-title">
    <h2 id="sizes-title">Sizes</h2>
    <p class="muted">24, 32, 48 and 96 px.</p>
    {#each families as family (family.harness)}
      <div class="row sizes" role="group" aria-label={family.label}>
        {#each sizes as size (size)}
          <AgentSprite
            name="juno"
            harness={family.harness}
            hue="blue"
            state="needs-you"
            {size}
          />
        {/each}
      </div>
    {/each}
  </section>

  <section class="panel" aria-labelledby="names-title">
    <h2 id="names-title">Names</h2>
    <p class="muted">The same name always draws the same sprite.</p>
    {#each families as family (family.harness)}
      <div class="row" role="group" aria-label={family.label}>
        {#each names as name, index (name)}
          <AgentSprite
            {name}
            harness={family.harness}
            hue={hues[index % hues.length] ?? 'neutral'}
            size={48}
          />
        {/each}
      </div>
    {/each}
  </section>

  <section class="panel" aria-labelledby="motion-title">
    <h2 id="motion-title">Motion</h2>
    <p class="muted">
      Animation runs only when a surface asks for it and never under reduced
      motion. First row still, second row animated.
    </p>
    {#each [false, true] as animate (animate)}
      <div class="row" role="group" aria-label={animate ? 'Animated' : 'Still'}>
        {#each ['working', 'needs-you'] as const as state (state)}
          {#each families as family (family.harness)}
            <AgentSprite
              name="atlas"
              harness={family.harness}
              hue="green"
              {state}
              size={48}
              {animate}
            />
          {/each}
        {/each}
      </div>
    {/each}
  </section>
</section>

<style>
  .sprites {
    display: grid;
    gap: var(--space-5);
    min-width: 0;
  }

  h1 {
    font-size: var(--font-size-xl);
    font-weight: var(--font-weight-semibold);
    line-height: var(--line-height-tight);
  }

  h2 {
    font-size: var(--font-size-lg);
    font-weight: var(--font-weight-semibold);
    line-height: var(--line-height-tight);
  }

  h3 {
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-semibold);
    color: var(--ink-muted);
  }

  .muted {
    color: var(--ink-muted);
    font-size: var(--font-size-sm);
  }

  .panel {
    display: grid;
    gap: var(--space-3);
    min-width: 0;
    padding: var(--density-panel);
    background: var(--surface);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-panel);
    box-shadow: var(--shadow-panel);
  }

  .hues {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 15rem), 1fr));
    gap: var(--space-4);
  }

  .hue {
    display: grid;
    gap: var(--space-2);
  }

  .row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3);
  }

  .sizes {
    align-items: flex-end;
  }
</style>
