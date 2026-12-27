<script lang="ts">
  import PageTitle from '#lib/shell/PageTitle.svelte';
  import { onMount, untrack } from 'svelte';
  import { API_BASE_URL } from '$app/env/public';
  import { HttpBenchSettings } from '#lib/api/benches/bench-settings.ts';
  import { HttpBenches } from '#lib/api/benches/http-benches.ts';
  import { BenchFormat } from '#lib/benches/bench-format.ts';
  import { BenchOverviewView } from '#lib/benches/bench-overview-view.ts';
  import { BenchToolingView } from '#lib/benches/tooling/bench-tooling-view.ts';
  import { BenchHarnessView } from '#lib/benches/harnesses/bench-harness-view.ts';
  import { HarnessMatrix } from '#lib/benches/harnesses/harness-matrix.ts';
  import { LiveBenches } from '#lib/benches/live-benches.ts';
  import BenchContainersRow from '#lib/benches-ui/BenchContainersRow.svelte';
  import BenchChartsSection from '#lib/benches-ui/BenchChartsSection.svelte';
  import BenchOutdatedSessions from '#lib/benches-ui/BenchOutdatedSessions.svelte';
  import BenchPresencePill from '#lib/benches-ui/BenchPresencePill.svelte';
  import BenchProcessList from '#lib/benches-ui/BenchProcessList.svelte';
  import BenchToolingPanel from '#lib/benches-ui/BenchToolingPanel.svelte';
  import BenchSettingsPanel from '#lib/benches-ui/BenchSettingsPanel.svelte';
  import GaugeBar from '#lib/benches-ui/GaugeBar.svelte';
  import HarnessMatrixTable from '#lib/benches-ui/HarnessMatrixTable.svelte';
  import HarnessUpdateNotGranted from '#lib/benches-ui/HarnessUpdateNotGranted.svelte';
  import HarnessUpdateControl from '#lib/benches-ui/HarnessUpdateControl.svelte';
  import HarnessUpdateRefresh from '#lib/benches-ui/HarnessUpdateRefresh.svelte';
  import { ClockRefresh } from '#lib/clock/clock-refresh.ts';
  import { RelativeTime } from '#lib/github-feed/relative-time.ts';
  import HomeSection from '#lib/home-ui/HomeSection.svelte';
  import { getLiveEventStream } from '#lib/live/live-event-stream-context.ts';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();

  const reads = HttpBenches.inBrowser({ baseUrl: API_BASE_URL });
  const benchId = untrack(() => data.benchId);
  const feed = new LiveBenches({
    initial: untrack(() =>
      data.benches.status === 'loaded' ? data.benches.benches : [],
    ),
    loaded: untrack(() => data.benches.status === 'loaded'),
    stream: getLiveEventStream(),
    reads,
    settings: HttpBenchSettings.inBrowser({ baseUrl: API_BASE_URL }),
    benchId,
  });

  let now = $state(new Date());
  const overview = $derived(feed.benches[0] ?? null);
  const view = $derived(
    overview === null ? null : new BenchOverviewView({ overview, now }),
  );
  const bench = $derived(overview?.state ?? null);
  const updates = $derived(
    new BenchHarnessView({ matrices: data.harnessUpdates, now }),
  );
  const matrix = $derived(
    new HarnessMatrix({
      benches: bench === null ? [] : [bench],
      latestVersions: updates.latestVersions,
    }),
  );
  const outdatedSessions = $derived(
    data.tooling === null
      ? []
      : new BenchToolingView({ tooling: data.tooling }).outdatedSessions,
  );
  const toolingVersions = $derived(
    data.tooling === null
      ? ''
      : new BenchToolingView({ tooling: data.tooling }).installedVersions,
  );
  const diskTotalBytes = $derived(
    overview?.latest?.disks.reduce((sum, disk) => sum + disk.totalBytes, 0) ??
      null,
  );
  const settingsMessage = $derived(form?.benches?.message ?? null);
  const updateMessage = $derived(form?.harnessUpdate?.message ?? null);

  $effect(() => {
    const seconds = data.settings?.effective.samplingIntervalSeconds;
    if (seconds !== undefined)
      untrack(() => feed.followInterval(benchId, seconds));
  });

  onMount(() => {
    const stopFollowing = feed.start();
    const stopClock = new ClockRefresh({
      refresh: () => {
        now = new Date();
      },
      intervalMs: 30_000,
    }).start();
    return () => {
      stopFollowing();
      stopClock();
    };
  });
</script>

<PageTitle title={`${bench?.name ?? 'Bench'} · Benches`} />

<section class="bench" aria-labelledby="bench-title">
  <a class="back" href="/benches">← All benches</a>

  {#if data.benches.status === 'no-active-workspace'}
    <p class="muted" role="status">No active workspace</p>
  {:else if !feed.loaded || bench === null || view === null}
    <div class="notice" role="status">
      <p class="title">This bench didn’t load</p>
      <p class="body">
        Mission Control didn’t send it. Reload to try again; the rest of Dash
        still works.
      </p>
    </div>
  {:else}
    <header class="intro">
      <div class="heading">
        <h1 id="bench-title">{bench.name}</h1>
        <BenchPresencePill kind={view.presence} />
      </div>
      <p class="muted">
        <code>{bench.benchId}</code>
        · {bench.lastReportedAt === null
          ? 'never reported'
          : `reported ${RelativeTime.since(new Date(bench.lastReportedAt), now)}`}
      </p>
    </header>

    <HomeSection id="now-title" title="Right now">
      <div class="gauges">
        <GaugeBar name="CPU" gauge={view.cpu} />
        <GaugeBar name="Memory" gauge={view.memory} />
        <GaugeBar name="Disk" gauge={view.disk} />
      </div>
    </HomeSection>

    <HomeSection id="system-title" title="System">
      {#if bench.info === null}
        <p class="empty">This bench hasn’t reported what it is yet.</p>
      {:else}
        <dl class="facts">
          <div>
            <dt>Hostname</dt>
            <dd>{bench.info.hostname}</dd>
          </div>
          <div>
            <dt>Operating system</dt>
            <dd>{BenchFormat.operatingSystem(bench.info.os)}</dd>
          </div>
          <div>
            <dt>Architecture</dt>
            <dd>{bench.info.architecture}</dd>
          </div>
          <div>
            <dt>Processor</dt>
            <dd>{bench.info.cpu.model}, {bench.info.cpu.cores} cores</dd>
          </div>
          <div>
            <dt>Memory</dt>
            <dd>{BenchFormat.bytes(bench.info.memoryTotalBytes)}</dd>
          </div>
          <div>
            <dt>Daemon</dt>
            <dd>{bench.info.daemonVersion}</dd>
          </div>
          <BenchContainersRow sandbox={bench.info.tasks?.sandbox} />
        </dl>
      {/if}
    </HomeSection>

    <BenchChartsSection
      {benchId}
      {reads}
      refreshKey={bench.lastReportedAt}
      memoryTotalBytes={bench.info?.memoryTotalBytes ?? null}
      {diskTotalBytes}
    />

    <HomeSection id="processes-title" title="Watched processes">
      <BenchProcessList
        benchName={bench.name}
        processes={bench.processes?.processes ?? null}
      />
    </HomeSection>

    {#if updates.canUpdate(bench.benchId) === false}
      <HarnessUpdateNotGranted />
    {/if}

    <HomeSection id="tooling-title" title="Daemon and plugins">
      {#snippet aside()}Installed on this bench, and the latest{/snippet}
      <BenchToolingPanel
        benchId={bench.benchId}
        benchName={bench.name}
        tooling={data.tooling}
        {updates}
        message={updateMessage === null
          ? null
          : {
              harnessId: form?.harnessUpdate?.harnessId ?? null,
              text: updateMessage,
            }}
      />
    </HomeSection>

    {#if outdatedSessions.length > 0}
      <HomeSection
        id="outdated-sessions-title"
        title="Sessions on older plugins"
      >
        {#snippet aside()}Updating a plugin reaches new sessions only{/snippet}
        <BenchOutdatedSessions
          benchName={bench.name}
          sessions={outdatedSessions}
          {now}
        />
      </HomeSection>
    {/if}

    <HomeSection id="harnesses-title" title="Harness versions">
      {#snippet aside()}Installed on this bench{/snippet}
      <HarnessMatrixTable {matrix} label={`Harness versions on ${bench.name}`}>
        {#snippet update(cell)}
          <HarnessUpdateControl
            {cell}
            control={updates.control({
              benchId: cell.benchId,
              harnessId: cell.harnessId,
              status: cell.status,
            })}
            message={form?.harnessUpdate?.benchId === cell.benchId &&
            form?.harnessUpdate?.harnessId === cell.harnessId
              ? updateMessage
              : null}
          />
        {/snippet}
      </HarnessMatrixTable>
      {#if updateMessage !== null && form?.harnessUpdate?.benchId === null}
        <p class="auth-error" role="alert">{updateMessage}</p>
      {/if}
    </HomeSection>
    <HarnessUpdateRefresh
      unfinished={updates.hasUnfinishedUpdate}
      installedVersions={`${matrix.installedVersions} ${toolingVersions} ${bench.info?.daemonVersion ?? ''}`}
    />

    {#if data.settings !== null}
      <BenchSettingsPanel
        title="Settings"
        bench={data.settings}
        viewerId={data.viewer?.id ?? null}
        message={form?.benches?.benchId === bench.benchId
          ? settingsMessage
          : null}
        messageSetting={form?.benches?.setting}
      />
    {/if}
  {/if}
</section>

<style>
  .bench {
    display: grid;
    gap: var(--space-5);
    min-width: 0;
  }

  .back {
    display: inline-flex;
    align-items: center;
    min-height: var(--touch-target);
    width: fit-content;
    color: var(--ink-muted);
  }

  .intro {
    display: grid;
    gap: var(--space-1);
  }

  .heading {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2) var(--space-3);
  }

  h1 {
    font-family: var(--font-display);
    font-size: var(--font-size-xl);
    font-weight: var(--font-weight-semibold);
    letter-spacing: -0.015em;
    line-height: var(--line-height-tight);
    overflow-wrap: anywhere;
  }

  .muted,
  .empty {
    color: var(--ink-muted);
  }

  .empty {
    padding: var(--density-row-block) var(--density-row-inline);
    font-size: var(--font-size-sm);
  }

  .gauges {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 14rem), 1fr));
    gap: var(--space-4);
    padding: var(--density-panel);
  }

  .facts {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 14rem), 1fr));
    gap: var(--space-4);
    margin: 0;
    padding: var(--density-panel);
  }

  dt {
    font-size: var(--font-size-xs);
    color: var(--ink-muted);
  }

  dd {
    margin: 0;
    overflow-wrap: anywhere;
  }

  .notice {
    display: grid;
    gap: var(--space-1);
    padding: var(--space-4);
    border-radius: var(--radius-control);
    background: var(--warn-surface);
  }

  .title {
    font-weight: var(--font-weight-medium);
    color: var(--warn);
  }

  .body {
    font-size: var(--font-size-sm);
    color: var(--ink-muted);
  }
</style>
