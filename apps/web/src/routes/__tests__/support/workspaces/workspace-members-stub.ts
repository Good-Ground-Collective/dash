import { z } from 'zod';
import type { StubPerson } from '#support/stub-request.ts';
import {
  type StubWorkspace,
  StubWorkspaces,
} from '#support/workspaces/stub-workspaces.ts';

type Role = StubWorkspace['role'];

interface StubMember {
  userId: string;
  name: string;
  role: Role;
}

export interface StubMembersAnswer {
  status: number;
  body: object | null;
}

/** The person's own memberships, which the member routes change. */
export interface StubOwnMemberships {
  find(workspaceId: string): StubWorkspace | null;
  change(workspace: StubWorkspace): void;
  forget(workspaceId: string): void;
}

const roleSchema = z.object({ role: z.enum(['owner', 'member']) });
const graceId = '33333333-3333-4333-8333-333333333333';
const workspacePath =
  /^\/api\/workspaces\/([^/]+)(?:\/(members|leave)(?:\/([^/]+))?)?$/u;

export const workspaceMembersStubPropsSchema = z.object({
  memberships: z.custom<StubOwnMemberships>(),
  account: z.custom<() => StubPerson | null>(
    (value) => value instanceof Function,
  ),
  stale: z.custom<() => boolean>((value) => value instanceof Function),
});

/**
 * Stands in for `/api/workspaces/:id`: rename, delete, its members and leaving. Besides the
 * person, each workspace holds Grace Hopper. It refuses with the codes Mission Control does,
 * going by the person's role there: deleting also needs a fresh sign-in, and the last owner can't
 * leave, be removed or be demoted.
 */
export class WorkspaceMembersStub {
  private readonly memberships: StubOwnMemberships;
  private readonly account: () => StubPerson | null;
  private readonly stale: () => boolean;
  private others = new Map<string, StubMember[]>();

  constructor(props: z.input<typeof workspaceMembersStubPropsSchema>) {
    const { memberships, account, stale } =
      workspaceMembersStubPropsSchema.parse(props);
    this.memberships = memberships;
    this.account = account;
    this.stale = stale;
    this.reset('member');
  }

  /** `graceRole` is what Grace is in the first workspace. */
  reset(graceRole: Role): void {
    const grace = (role: Role): StubMember[] => [
      { userId: graceId, name: 'Grace Hopper', role },
    ];
    this.others = new Map([
      [StubWorkspaces.FIRST_ID, grace(graceRole)],
      [StubWorkspaces.SECOND_ID, grace('owner')],
    ]);
  }

  serve(asked: {
    method: string;
    pathname: string;
    body: string;
  }): StubMembersAnswer {
    const [, workspaceId = '', part, userId] =
      workspacePath.exec(asked.pathname) ?? [];
    const own = this.memberships.find(workspaceId);
    if (own === null) return this.refuse(404, 'WORKSPACE_NOT_FOUND');

    if (part === 'leave') return this.leave(own);
    if (part === undefined) {
      return asked.method === 'DELETE'
        ? this.delete(own)
        : this.rename(own, asked.body);
    }
    if (userId === undefined) {
      return { status: 200, body: { members: this.members(own) } };
    }
    return asked.method === 'DELETE'
      ? this.remove(own, userId)
      : this.changeRole(own, userId, roleSchema.parse(JSON.parse(asked.body)));
  }

  private members(own: StubWorkspace): StubMember[] {
    const person = this.account();
    return [
      {
        userId: person?.id ?? '',
        name: person?.name ?? '',
        role: own.role,
      },
      ...(this.others.get(own.id) ?? []),
    ];
  }

  private rename(own: StubWorkspace, body: string): StubMembersAnswer {
    if (!own.permissions.includes('workspace:rename')) return this.denied();
    const { name } = z.object({ name: z.string() }).parse(JSON.parse(body));
    this.memberships.change({ ...own, name });
    return { status: 200, body: { id: own.id, name } };
  }

  private delete(own: StubWorkspace): StubMembersAnswer {
    if (!own.permissions.includes('workspace:delete')) return this.denied();
    if (this.stale()) return this.refuse(403, 'SESSION_NOT_FRESH');
    this.memberships.forget(own.id);
    return { status: 204, body: null };
  }

  private leave(own: StubWorkspace): StubMembersAnswer {
    if (this.isLastOwner(own, this.account()?.id ?? ''))
      return this.lastOwner();
    this.memberships.forget(own.id);
    return { status: 204, body: null };
  }

  private remove(own: StubWorkspace, userId: string): StubMembersAnswer {
    if (!own.permissions.includes('members:manage')) return this.denied();
    if (this.isLastOwner(own, userId)) return this.lastOwner();
    const others = this.others.get(own.id) ?? [];
    if (!others.some((member) => member.userId === userId)) {
      return this.refuse(404, 'WORKSPACE_MEMBER_NOT_FOUND');
    }
    this.others.set(
      own.id,
      others.filter((member) => member.userId !== userId),
    );
    return { status: 204, body: null };
  }

  private changeRole(
    own: StubWorkspace,
    userId: string,
    { role }: z.infer<typeof roleSchema>,
  ): StubMembersAnswer {
    if (!own.permissions.includes('roles:assign')) return this.denied();
    const member = this.members(own).find(
      (candidate) => candidate.userId === userId,
    );
    if (member === undefined) {
      return this.refuse(404, 'WORKSPACE_MEMBER_NOT_FOUND');
    }
    if (role !== 'owner' && this.isLastOwner(own, userId)) {
      return this.lastOwner();
    }

    if (userId === this.account()?.id) {
      this.memberships.change(StubWorkspaces.as(own, role));
    } else {
      this.others.set(
        own.id,
        (this.others.get(own.id) ?? []).map((other) =>
          other.userId === userId ? { ...other, role } : other,
        ),
      );
    }
    return { status: 200, body: { ...member, role } };
  }

  private isLastOwner(own: StubWorkspace, userId: string): boolean {
    const owners = this.members(own).filter(({ role }) => role === 'owner');
    return owners.length === 1 && owners[0]?.userId === userId;
  }

  private lastOwner(): StubMembersAnswer {
    return this.refuse(409, 'WORKSPACE_LAST_OWNER');
  }

  private denied(): StubMembersAnswer {
    return this.refuse(403, 'WORKSPACE_PERMISSION_DENIED');
  }

  private refuse(status: number, code: string): StubMembersAnswer {
    return { status, body: { code } };
  }
}
