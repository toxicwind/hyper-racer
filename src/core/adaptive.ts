/**
 * AdaptiveRouter — race-calibrated adaptive dispatch.
 * Runs a HyperRacer calibration over the candidate set, pins the winner as the
 * active route, and keeps serving through it (with manual override + telemetry).
 */
import { HyperRacer } from './racer.js';
import type { CandidateResult } from '../types.js';

export interface AdaptiveRouterOptions {
  /** Candidate to serve before the first calibration completes */
  fallbackCandidate?: string;
  /** Inputs used for the calibration race */
  calibrationInputs?: unknown[][];
  /** Warm-up iterations per candidate during calibration */
  warmupCount?: number;
  /** Minimum measurement window per candidate in ms during calibration */
  minMeasurementMs?: number;
  /** Custom output comparator for equivalence checks */
  comparator?: (a: unknown, b: unknown) => boolean;
}

export interface CandidateRanking {
  name: string;
  speedup: number;
  opsPerSec: number;
}

export interface RouterTelemetry {
  activeCandidate: string;
  invocations: number;
  calibratedAt: string;
  candidateRankings: CandidateRanking[];
}

export class AdaptiveRouter<TArgs extends unknown[] = unknown[], TReturn = unknown> {
  activeCandidateName: string;
  invocationCount = 0;
  calibratedDate = 'uncalibrated';
  rankings: CandidateRanking[] = [];

  readonly name: string;
  private candidates: Record<string, (...args: TArgs) => TReturn | Promise<TReturn>>;
  private options: AdaptiveRouterOptions;

  constructor(
    name: string,
    candidates: Record<string, (...args: TArgs) => TReturn | Promise<TReturn>>,
    options: AdaptiveRouterOptions = {},
  ) {
    this.name = name;
    this.candidates = candidates;
    this.options = options;
    const keys = Object.keys(candidates);
    if (keys.length === 0) {
      throw new Error(`AdaptiveRouter [${name}] requires at least one candidate implementation.`);
    }
    this.activeCandidateName = options.fallbackCandidate || keys[0]!;
  }

  async calibrate(): Promise<string> {
    const racer = new HyperRacer();
    const candidateAdapters: Record<string, (input: TArgs) => TReturn | Promise<TReturn>> = {};

    for (const [key, fn] of Object.entries(this.candidates)) {
      candidateAdapters[key] = (args: TArgs) => fn(...args);
    }

    const testInputs = (this.options.calibrationInputs || []) as TArgs[];

    const result = await racer.race<TArgs, TReturn>(
      `Adaptive Calibration: ${this.name}`,
      candidateAdapters,
      {
        testInputs,
        warmupIterations: this.options.warmupCount ?? 150,
        minIterations: 100,
        maxTimeMs: this.options.minMeasurementMs ?? 300,
        comparator: this.options.comparator as ((a: TReturn, b: TReturn) => boolean) | undefined,
      },
    );

    this.activeCandidateName = result.winner.name;
    this.calibratedDate = result.timestamp;
    this.rankings = result.candidates.map((c: CandidateResult) => ({
      name: c.name,
      speedup: c.speedup,
      opsPerSec: c.stats.opsPerSec,
    }));

    return this.activeCandidateName;
  }

  execute(...args: TArgs): TReturn | Promise<TReturn> {
    this.invocationCount++;
    const targetFn = this.candidates[this.activeCandidateName];
    if (!targetFn) {
      const fallback = Object.values(this.candidates)[0]!;
      return fallback(...args);
    }
    return targetFn(...args);
  }

  getActiveCandidateName(): string {
    return this.activeCandidateName;
  }

  forceCandidate(name: string): void {
    if (!this.candidates[name]) {
      throw new Error(`Candidate [${name}] does not exist in router [${this.name}].`);
    }
    this.activeCandidateName = name;
  }

  getTelemetry(): RouterTelemetry {
    return {
      activeCandidate: this.activeCandidateName,
      invocations: this.invocationCount,
      calibratedAt: this.calibratedDate,
      candidateRankings: this.rankings,
    };
  }
}

export function createAdaptiveRoute<TArgs extends unknown[] = unknown[], TReturn = unknown>(
  name: string,
  candidates: Record<string, (...args: TArgs) => TReturn | Promise<TReturn>>,
  options?: AdaptiveRouterOptions,
): AdaptiveRouter<TArgs, TReturn> {
  return new AdaptiveRouter(name, candidates, options);
}
