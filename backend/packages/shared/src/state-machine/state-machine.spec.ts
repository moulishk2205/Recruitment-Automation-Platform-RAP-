import { InvalidStateTransitionException } from '../errors/app.exception';
import { StateMachine } from './state-machine';

type Light = 'RED' | 'GREEN' | 'YELLOW';

describe('StateMachine', () => {
  const sm = new StateMachine<Light>('Light', {
    RED: ['GREEN'],
    GREEN: ['YELLOW'],
    YELLOW: ['RED'],
  });

  it('allows declared transitions', () => {
    expect(sm.canTransition('RED', 'GREEN')).toBe(true);
    expect(sm.canTransition('GREEN', 'YELLOW')).toBe(true);
  });

  it('treats a self-transition as legal (idempotent write)', () => {
    expect(sm.canTransition('RED', 'RED')).toBe(true);
  });

  it('rejects undeclared transitions', () => {
    expect(sm.canTransition('RED', 'YELLOW')).toBe(false);
  });

  it('assert() throws a typed exception on an illegal transition', () => {
    expect(() => sm.assert('RED', 'YELLOW')).toThrow(InvalidStateTransitionException);
  });

  it('assert() passes on a legal transition', () => {
    expect(() => sm.assert('RED', 'GREEN')).not.toThrow();
  });

  it('reports terminal states', () => {
    const terminal = new StateMachine<'A' | 'DONE'>('X', { A: ['DONE'], DONE: [] });
    expect(terminal.isTerminal('DONE')).toBe(true);
    expect(terminal.isTerminal('A')).toBe(false);
  });
});
