import {
  fixedNow,
  graceId,
} from '#src/connections/__tests__/support/connections-harness.ts';
import { fakeJiraSite } from '#src/connections/__tests__/support/jira-site-support.ts';
import { JiraAgentAccessScene } from '#src/jira-agent-access/__tests__/support/jira-agent-access-scene.ts';
import type { JiraAgentSite } from '#src/jira-agent-access/contracts/jira-agent-access.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

/** The starting points of the agent access route tests, and the answers they expect. */
export class JiraAgentAccessRouteScenes {
  private readonly running: JiraAgentAccessScene[] = [];

  async started(
    props: { withApp?: boolean; installUrl?: string } = {},
  ): Promise<JiraAgentAccessScene> {
    const scene = await JiraAgentAccessScene.started(props);
    this.running.push(scene);
    return scene;
  }

  async installed(): Promise<JiraAgentAccessScene> {
    const scene = await this.started();
    await scene.install();
    return scene;
  }

  /** Ada stays an owner, and Grace joins as one with no Jira connection of her own. */
  async withGrace(): Promise<JiraAgentAccessScene> {
    const scene = await this.installed();
    scene.harness.join({
      userId: graceId,
      workspaceId: foundingWorkspaceId,
      role: 'owner',
    });
    return scene;
  }

  async stop(): Promise<void> {
    await Promise.all(
      this.running.splice(0).map(async (scene) => scene.stop()),
    );
  }

  static entry(changed: Partial<JiraAgentSite>): JiraAgentSite {
    return {
      site: fakeJiraSite,
      siteConnected: true,
      access: 'none',
      working: false,
      app: { installed: false, connection: null },
      serviceAccount: null,
      ...changed,
    };
  }

  /** A connection made and checked at the frozen clock's time. */
  static connection(
    changed: Partial<NonNullable<JiraAgentSite['app']['connection']>> = {},
  ) {
    const at = fixedNow.toISOString();
    return {
      connectedAt: at,
      problem: null,
      missingPermissions: [],
      checkedAt: at,
      ...changed,
    };
  }
}
