import { randomUUID } from 'node:crypto';

/**
 * Remote approval of Claude Code permission prompts (opt-in: AGENTDECK_REMOTE_APPROVAL=1).
 *
 * The PermissionRequest hook (plugin/hooks/approve.sh) POSTs to /hook/permission and waits.
 * The server keeps that request open here until one of:
 *   • someone taps Permitir/Negar on the panel → the hook prints the decision to Claude Code
 *   • the session moves on (answered in the terminal, next tool, Stop…) → no decision
 *   • the wait expires → no decision, Claude Code's normal prompt applies
 * "No decision" always falls back to Claude Code's own behaviour, never to an implicit allow.
 */

export type Decision = 'allow' | 'deny';

export interface PendingApproval {
  id: string;
  sessionId: string;
  tool: string;
  detail: string;
  createdAt: number;
  expiresAt: number;
}

interface Entry extends PendingApproval {
  settle: (d: Decision | null) => void;
  timer: NodeJS.Timeout;
}

export class Approvals {
  private readonly byId = new Map<string, Entry>();

  /** Resolves with the decision, or null when there is none (timeout, cancelled, superseded). */
  open(sessionId: string, tool: string, detail: string, waitMs: number): { approval: PendingApproval; decision: Promise<Decision | null> } {
    this.cancelSession(sessionId); // one pending prompt per session
    const now = Date.now();
    let settle!: (d: Decision | null) => void;
    const decision = new Promise<Decision | null>((resolve) => {
      settle = resolve;
    });
    const id = randomUUID();
    const entry: Entry = {
      id,
      sessionId,
      tool,
      detail,
      createdAt: now,
      expiresAt: now + waitMs,
      settle: (d) => {
        if (!this.byId.has(id)) return;
        clearTimeout(entry.timer);
        this.byId.delete(id);
        settle(d);
      },
      timer: setTimeout(() => entry.settle(null), waitMs),
    };
    this.byId.set(id, entry);
    const { settle: _s, timer: _t, ...approval } = entry;
    return { approval, decision };
  }

  decide(id: string, decision: Decision): PendingApproval | null {
    const e = this.byId.get(id);
    if (!e) return null;
    const { settle: _s, timer: _t, ...approval } = e;
    e.settle(decision);
    return approval;
  }

  /** The session did something else (answered in the terminal, ran another tool, stopped). */
  cancelSession(sessionId: string): void {
    for (const e of [...this.byId.values()]) if (e.sessionId === sessionId) e.settle(null);
  }

  cancel(id: string): void {
    this.byId.get(id)?.settle(null);
  }

  forSession(sessionId: string): PendingApproval | null {
    for (const e of this.byId.values()) {
      if (e.sessionId === sessionId) {
        const { settle: _s, timer: _t, ...approval } = e;
        return approval;
      }
    }
    return null;
  }
}

export function hookOutput(decision: Decision): string {
  return JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'PermissionRequest',
      decision:
        decision === 'allow'
          ? { behavior: 'allow' }
          : { behavior: 'deny', message: 'Negado pelo usuário no Agent Deck.' },
    },
  });
}
