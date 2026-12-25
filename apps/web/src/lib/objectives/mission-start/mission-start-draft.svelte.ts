import { z } from 'zod';
import type {
  MissionReadinessQuery,
  ObjectiveMissionStarts,
} from '#lib/api/objective-missions/http-objective-mission-starts.ts';
import {
  baseBranchSchema,
  type MissionReadinessCheck,
  ticketsInFlightSchema,
  trustedLoginSchema,
} from '#lib/api/objective-missions/objective-mission-contracts.ts';
import { MissionRunDefaults } from '#lib/objectives/mission-start/mission-run-defaults.ts';
import type { MissionStartOffer } from '#lib/objectives/mission-start/mission-start-offers.ts';

export const missionStartDraftPropsSchema = z.object({
  offer: z.custom<MissionStartOffer>(),
  starts: z.custom<ObjectiveMissionStarts>(),
});

export type MissionStartDraftProps = z.input<
  typeof missionStartDraftPropsSchema
>;

/** The latest readiness answer, and the choices it was asked about. */
interface ReadinessAnswer {
  key: string;
  checks: MissionReadinessCheck[] | null;
}

/** The mission the person is choosing in the sheet, and whether it can start. */
export class MissionStartDraftSvelte {
  readonly offer: MissionStartOffer;
  agentId = $state('');
  benchId = $state('');
  claudeTokenId = $state('');
  logins = $state<string[]>([]);
  baseBranch = $state('');
  tickets = $state<number | null>(null);
  private readonly starts: ObjectiveMissionStarts;
  private ticketsChosen = false;
  private asked = '';
  private answer = $state<ReadinessAnswer | null>(null);

  constructor(props: MissionStartDraftProps) {
    const { offer, starts } = missionStartDraftPropsSchema.parse(props);
    this.offer = offer;
    this.starts = starts;
    this.logins = offer.login === null ? [] : [offer.login];
    this.baseBranch = offer.baseBranch;
    this.pickAgent(offer.agents?.[0]?.id ?? '');
  }

  get ticketsValid(): boolean {
    return ticketsInFlightSchema.safeParse(this.tickets).success;
  }

  get baseBranchValid(): boolean {
    return baseBranchSchema.safeParse(this.baseBranch).success;
  }

  /** The choices readiness depends on, `null` until they can be asked about. */
  get readinessKey(): string | null {
    const query = this.query;
    return query === null ? null : JSON.stringify(query);
  }

  /** The checks last answered, kept on screen while newer choices are being checked. */
  get checks(): MissionReadinessCheck[] {
    return this.answer?.checks ?? [];
  }

  get checking(): boolean {
    return this.readinessKey !== null && this.answer?.key !== this.readinessKey;
  }

  get checkFailed(): boolean {
    return !this.checking && this.answer?.checks === null;
  }

  get canStart(): boolean {
    return (
      this.readinessKey !== null &&
      !this.checking &&
      this.answer?.checks?.every(({ status }) => status !== 'fail') === true &&
      this.logins.length > 0 &&
      this.baseBranchValid
    );
  }

  /** Whether the bench a task would route to is one the agent's own bench list leaves out. */
  get benchUnassigned(): boolean {
    const assigned =
      this.offer.agents?.find(({ id }) => id === this.agentId)?.benches ?? [];
    const routed =
      this.benchId ||
      assigned.find(({ isDefault }) => isDefault)?.benchId ||
      this.offer.benches?.defaultBenchId;
    return (
      assigned.length > 0 &&
      routed != null &&
      !assigned.some(({ benchId }) => benchId === routed)
    );
  }

  private get query(): MissionReadinessQuery | null {
    const tickets = ticketsInFlightSchema.safeParse(this.tickets);
    if (this.agentId === '' || !tickets.success) return null;
    return {
      agentId: this.agentId,
      benchId: this.benchId || undefined,
      claudeTokenId: this.claudeTokenId || undefined,
      ticketsInFlight: tickets.data,
    };
  }

  /** Fills bench, token and tickets in flight from the agent. */
  pickAgent(agentId: string): void {
    this.agentId = agentId;
    const agent = this.offer.agents?.find(({ id }) => id === agentId);
    if (agent === undefined) return;
    const { benches, tokens } = this.offer;
    this.claudeTokenId = MissionRunDefaults.claudeTokenId({
      agentId,
      tokens,
      now: new Date(),
    });
    this.ticketsChosen = false;
    this.pickBench(MissionRunDefaults.benchId({ agent, benches }));
  }

  /** Re-caps tickets in flight to the bench's room, unless the person set them. */
  pickBench(benchId: string): void {
    this.benchId = benchId;
    if (this.ticketsChosen) return;
    this.tickets = MissionRunDefaults.ticketsInFlight({
      benchId,
      benches: this.offer.benches,
    });
  }

  chooseTickets(tickets: number | null): void {
    this.ticketsChosen = true;
    this.tickets = tickets;
  }

  /** `false`, adding nothing, for text that is not a GitHub login. */
  addLogin(text: string): boolean {
    const login = text.trim().replace(/^@/u, '');
    if (!trustedLoginSchema.safeParse(login).success) return false;
    const known = this.logins.some(
      (other) => other.toLowerCase() === login.toLowerCase(),
    );
    if (!known) this.logins = [...this.logins, login];
    return true;
  }

  removeLogin(login: string): void {
    this.logins = this.logins.filter((other) => other !== login);
  }

  /** Asks about the current choices. An answer overtaken by a newer question is dropped. */
  async check(): Promise<void> {
    const { query, readinessKey: key } = this;
    if (query === null || key === null) return;

    this.asked = key;
    if (this.answer?.checks === null) this.answer = null;

    let checks: MissionReadinessCheck[] | null = null;
    try {
      const report = await this.starts.missionReadiness({
        id: this.offer.objectiveId,
        query,
      });
      checks = report.checks;
    } catch (error) {
      console.warn(`Mission Control did not check readiness: ${String(error)}`);
    }

    if (this.asked === key) this.answer = { key, checks };
  }
}
