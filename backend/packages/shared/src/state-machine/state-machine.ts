import { InvalidStateTransitionException } from '../errors/app.exception';

/**
 * A tiny, dependency-free finite state machine.
 *
 * Domain modules declare the legal transitions for each entity once, then call
 * `assert(from, to)` before persisting a state change. Illegal transitions
 * throw an `InvalidStateTransitionException` (HTTP 409 with a stable code),
 * which keeps arbitrary-string state changes out of the codebase (RAP §6).
 */
export type TransitionMap<S extends string> = Readonly<Record<S, readonly S[]>>;

export class StateMachine<S extends string> {
  constructor(
    private readonly entity: string,
    private readonly transitions: TransitionMap<S>,
  ) {}

  /** All states reachable in a single step from `from`. */
  next(from: S): readonly S[] {
    return this.transitions[from] ?? [];
  }

  /** True when `from → to` is a declared, legal transition. */
  canTransition(from: S, to: S): boolean {
    if (from === to) return true;
    return this.next(from).includes(to);
  }

  /** Throws `InvalidStateTransitionException` when `from → to` is illegal. */
  assert(from: S, to: S): void {
    if (!this.canTransition(from, to)) {
      throw new InvalidStateTransitionException(this.entity, from, to);
    }
  }

  /** True when `state` has no outgoing transitions (terminal). */
  isTerminal(state: S): boolean {
    return this.next(state).length === 0;
  }
}
