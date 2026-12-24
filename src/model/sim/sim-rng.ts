import Alea from "alea";

export const SIM_RNG_STREAMS = ["weather", "demographics", "ai", "politics", "disasters", "monsters", "names"] as const;

export type SimRngStream = (typeof SIM_RNG_STREAMS)[number];

/** Serialized PRNG state for exact save/load parity */
export type SimRngSnapshot = Record<SimRngStream, [number, number, number, number]>;

type AleaPrng = ReturnType<typeof Alea> & {
  exportState?: () => [number, number, number, number];
  importState?: (state: [number, number, number, number]) => void;
};

/** Deterministic, named-substream PRNG backed by Alea */
export class SimRng {
  private readonly streams: Record<SimRngStream, AleaPrng>;

  constructor(
    readonly seed: string,
    snapshot?: SimRngSnapshot
  ) {
    this.streams = {} as Record<SimRngStream, AleaPrng>;
    for (const name of SIM_RNG_STREAMS) {
      const prng = Alea(`${seed}:sim:${name}`) as AleaPrng;
      if (snapshot?.[name]) {
        prng.importState(snapshot[name]);
      }
      this.streams[name] = prng;
    }
  }

  next(stream: SimRngStream): number {
    return this.streams[stream]();
  }

  int(stream: SimRngStream, min: number, max: number): number {
    return Math.floor(this.next(stream) * (max - min + 1)) + min;
  }

  chance(stream: SimRngStream, probability: number): boolean {
    return this.next(stream) < probability;
  }

  pick<T>(stream: SimRngStream, items: readonly T[]): T {
    return items[Math.floor(this.next(stream) * items.length)];
  }

  snapshot(): SimRngSnapshot {
    const state = {} as SimRngSnapshot;
    for (const name of SIM_RNG_STREAMS) {
      const prng = this.streams[name];
      if (!prng.exportState) {
        throw new Error(`Alea stream "${name}" does not support exportState`);
      }
      state[name] = prng.exportState();
    }
    return state;
  }
}
