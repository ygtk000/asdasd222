export type GamePhase =
  | 'None'
  | 'Lobby'
  | 'Matchmaking'
  | 'ReadyCheck'
  | 'ChampSelect'
  | 'GameStart'
  | 'InProgress'
  | 'WaitingForStats'
  | 'PreEndOfGame'
  | 'EndOfGame'
  | 'Reconnect'
  | 'TerminatedInError'
  | (string & {});

export interface PhaseChange {
  from: GamePhase;
  to: GamePhase;
}

type Listener<V> = (value: V) => void;

/** Minimal typed pub/sub. A throwing listener never blocks the others; errors go to `onError`. */
export class TypedEmitter<M extends Record<string, unknown>> {
  private readonly listeners = new Map<keyof M, Set<Listener<never>>>();

  constructor(private readonly onError: (error: unknown) => void = () => {}) {}

  on<K extends keyof M>(key: K, cb: Listener<M[K]>): () => void {
    let set = this.listeners.get(key);
    if (!set) {
      set = new Set();
      this.listeners.set(key, set);
    }
    set.add(cb as Listener<never>);
    return () => {
      set.delete(cb as Listener<never>);
    };
  }

  emit<K extends keyof M>(key: K, value: M[K]): void {
    const set = this.listeners.get(key);
    if (!set) return;
    for (const cb of [...set]) {
      try {
        (cb as Listener<M[K]>)(value);
      } catch (error) {
        this.onError(error);
      }
    }
  }
}
