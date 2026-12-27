import type {
  PlaywrightTestConfig,
  PlaywrightTestOptions,
  Project,
} from '@playwright/test';
import { z } from 'zod';
import {
  E2eUnclaimedServerError,
  E2eUnknownProjectError,
  E2eUnmatchedServerError,
} from './e2e-group-errors.ts';

type SuiteConfig = PlaywrightTestConfig<PlaywrightTestOptions>;

type SuiteProject = Project<PlaywrightTestOptions>;

type WebServer = Extract<
  NonNullable<SuiteConfig['webServer']>,
  readonly unknown[]
>[number];

const metadataSchema = z.object({
  missionControlUrl: z.string().optional(),
  live: z.boolean().optional(),
});

/** The Playwright config cut down to one group's projects and the servers they run against. */
export class E2eGroupConfig {
  /**
   * `config` with only the projects in `names` and their servers. Every
   * project's servers are matched first, whichever group is asked for. With
   * `reportFile`, the run also writes a JSON report there.
   */
  static narrow(
    config: SuiteConfig,
    names: readonly string[],
    reportFile?: string,
  ): SuiteConfig {
    const projects = config.projects ?? [];
    const servers = [config.webServer ?? []].flat();
    const needs = E2eGroupConfig.match(projects, servers);
    const unknown = names.filter(
      (name) => !projects.some((project) => project.name === name),
    );

    if (unknown.length > 0) {
      throw new E2eUnknownProjectError(unknown);
    }

    const selected = projects.filter((project) =>
      names.includes(project.name ?? ''),
    );
    const needed = new Set(
      selected.flatMap((project) => needs.get(project) ?? []),
    );

    const narrowed: SuiteConfig = {
      ...config,
      projects: selected,
      webServer: servers.filter((server) => needed.has(server)),
    };

    if (reportFile !== undefined) {
      narrowed.reporter = [
        [z.string().catch('list').parse(config.reporter)],
        ['json', { outputFile: reportFile }],
      ];
    }

    return narrowed;
  }

  /** A live Mission Control is already running, so a project marked `live` needs no server for it. */
  private static urlsOf(project: SuiteProject): (string | undefined)[] {
    const { missionControlUrl, live } = metadataSchema.parse(
      project.metadata ?? {},
    );
    const stubUrl = live === true ? undefined : missionControlUrl;

    return [project.use?.baseURL, ...(stubUrl === undefined ? [] : [stubUrl])];
  }

  private static match(
    projects: readonly SuiteProject[],
    servers: readonly WebServer[],
  ): Map<SuiteProject, WebServer[]> {
    const needs = new Map(
      projects.map((project) => [
        project,
        E2eGroupConfig.urlsOf(project).map((url) => {
          const server = servers.find(
            (candidate) =>
              url !== undefined &&
              candidate.url !== undefined &&
              new URL(candidate.url).origin === new URL(url).origin,
          );

          if (server === undefined) {
            throw new E2eUnmatchedServerError({
              project: project.name ?? '',
              url: url ?? 'no baseURL',
            });
          }

          return server;
        }),
      ]),
    );
    const claimed = new Set([...needs.values()].flat());
    const unclaimed = servers.find((server) => !claimed.has(server));

    if (unclaimed !== undefined) {
      throw new E2eUnclaimedServerError(unclaimed.url ?? unclaimed.command);
    }

    return needs;
  }
}
