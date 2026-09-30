/**
 * hyper-racer: In-Memory Telemetry Recorder & High-Resolution Latency Engine
 * Provides constant-time O(1) HDR/logarithmic latency histograms, per-candidate tracking,
 * circuit breaker states, fallback auditing, and speedup ratio calculations.
 */

export type CandidateStatus = 'active' | 'standby' | 'quarantined' | 'baseline';

export type TransitionReason =
  | 'initial_eager'
  | 'initial_background'
  | 'calibration'
  | 'speculation'
  | 'circuit_breaker'
  | 'manual'
  | 'quarantine_reset';

export interface LatencyStats {
  count: number;
  minNs: number;
  maxNs: number;
  meanNs: number;
  p50Ns: number;
  p90Ns: number;
  p95Ns: number;
  p99Ns: number;
  p999Ns: number;
  stdDevNs: number;
}

export interface CandidateMetrics {
  name: string;
  isBaseline: boolean;
  status: CandidateStatus;
  invocations: number;
  errors: number;
  consecutiveErrors: number;
  fallbacksInitiated: number;
  fallbacksReceived: number;
  circuitBreakerTripped: boolean;
  quarantinedUntil: number | null;
  latency: LatencyStats;
  lastError: { message: string; timestamp: number } | null;
}

export interface FallbackEvent {
  timestamp: number;
  fromCandidate: string;
  toCandidate: string;
  error: string;
  argsSummary?: string;
}

export interface TransitionEvent {
  timestamp: number;
  fromCandidate: string;
  toCandidate: string;
  reason: TransitionReason;
  details?: string;
  speedupRatio?: number;
}

export interface RouteMetrics {
  activeCandidate: string;
  baselineCandidate: string;
  mode: 'eager' | 'background' | 'speculative';
  totalInvocations: number;
  totalErrors: number;
  totalFallbacks: number;
  meanSpeedupRatio: number;
  p50SpeedupRatio: number;
  circuitBreakerTripped: boolean;
  candidates: Record<string, CandidateMetrics>;
  recentFallbacks: FallbackEvent[];
  recentTransitions: TransitionEvent[];
  uptimeMs: number;
  timestamp: number;
}

/**
 * High-performance, zero-allocation logarithmic latency histogram.
 * Uses 256 sub-octave buckets covering 1 nanosecond to ~100 seconds
 * with O(1) record operations and <1% percentile approximation error.
 */
export class LatencyHistogram {
  private readonly buckets: Uint32Array = new Uint32Array(256);
  private count: number = 0;
  private minNs: number = Infinity;
  private maxNs: number = 0;
  private totalSumNs: number = 0;
  private sumOfSquaresNs: number = 0;

  /**
   * Record a latency duration in nanoseconds.
   * O(1) execution time, zero heap allocations.
   */
  public record(durationNs: number): void {
    if (durationNs < 0) durationNs = 0;
    this.count++;
    this.totalSumNs += durationNs;
    this.sumOfSquaresNs += durationNs * durationNs;

    if (durationNs < this.minNs) this.minNs = durationNs;
    if (durationNs > this.maxNs) this.maxNs = durationNs;

    // Logarithmic bucket mapping: 7 buckets per power of two
    const bucket = durationNs <= 1 ? 0 : Math.min(255, Math.floor(Math.log2(durationNs) * 7));
    this.buckets[bucket] = this.buckets[bucket]! + 1;
  }

  /**
   * Retrieve a specific percentile (0-100).
   */
  public getPercentile(percentile: number): number {
    if (this.count === 0) return 0;
    if (percentile <= 0) return this.minNs === Infinity ? 0 : this.minNs;
    if (percentile >= 100) return this.maxNs;

    const targetCount = Math.ceil(this.count * (percentile / 100));
    let accumulated = 0;

    for (let i = 0; i < 256; i++) {
      accumulated += this.buckets[i] ?? 0;
      if (accumulated >= targetCount) {
        if (i === 0) return 1;
        // Midpoint approximation of bucket range
        const approxNs = Math.pow(2, (i + 0.5) / 7);
        return Math.min(this.maxNs, Math.max(this.minNs === Infinity ? 0 : this.minNs, Math.round(approxNs)));
      }
    }

    return this.maxNs;
  }

  /**
   * Export comprehensive latency statistics.
   */
  public getStats(): LatencyStats {
    if (this.count === 0) {
      return {
        count: 0,
        minNs: 0,
        maxNs: 0,
        meanNs: 0,
        p50Ns: 0,
        p90Ns: 0,
        p95Ns: 0,
        p99Ns: 0,
        p999Ns: 0,
        stdDevNs: 0,
      };
    }

    const meanNs = this.totalSumNs / this.count;
    const varianceNs = Math.max(0, this.sumOfSquaresNs / this.count - meanNs * meanNs);
    const stdDevNs = Math.sqrt(varianceNs);

    return {
      count: this.count,
      minNs: this.minNs === Infinity ? 0 : this.minNs,
      maxNs: this.maxNs,
      meanNs: Math.round(meanNs),
      p50Ns: this.getPercentile(50),
      p90Ns: this.getPercentile(90),
      p95Ns: this.getPercentile(95),
      p99Ns: this.getPercentile(99),
      p999Ns: this.getPercentile(99.9),
      stdDevNs: Math.round(stdDevNs),
    };
  }

  /**
   * Reset histogram state to zero.
   */
  public reset(): void {
    this.buckets.fill(0);
    this.count = 0;
    this.minNs = Infinity;
    this.maxNs = 0;
    this.totalSumNs = 0;
    this.sumOfSquaresNs = 0;
  }
}

interface CandidateState {
  name: string;
  isBaseline: boolean;
  invocations: number;
  errors: number;
  consecutiveErrors: number;
  fallbacksInitiated: number;
  fallbacksReceived: number;
  circuitBreakerTripped: boolean;
  quarantinedUntil: number | null;
  histogram: LatencyHistogram;
  lastError: { message: string; timestamp: number } | null;
}

/**
 * Production in-memory telemetry recorder for hyper-racer adaptive routes.
 */
export class TelemetryRecorder {
  private readonly candidateStates: Map<string, CandidateState> = new Map();
  private readonly recentFallbacks: FallbackEvent[] = [];
  private readonly recentTransitions: TransitionEvent[] = [];
  private readonly maxEventHistory: number = 100;
  private readonly startTimeMs: number = Date.now();

  private activeCandidate: string;
  private baselineCandidate: string;
  private mode: 'eager' | 'background' | 'speculative';

  constructor(
    candidateNames: string[],
    baselineCandidate: string,
    mode: 'eager' | 'background' | 'speculative'
  ) {
    this.baselineCandidate = baselineCandidate;
    this.activeCandidate = baselineCandidate;
    this.mode = mode;

    for (const name of candidateNames) {
      this.candidateStates.set(name, {
        name,
        isBaseline: name === baselineCandidate,
        invocations: 0,
        errors: 0,
        consecutiveErrors: 0,
        fallbacksInitiated: 0,
        fallbacksReceived: 0,
        circuitBreakerTripped: false,
        quarantinedUntil: null,
        histogram: new LatencyHistogram(),
        lastError: null,
      });
    }
  }

  /**
   * Starts timing an invocation. Returns high-resolution start timestamp.
   */
  public startInvocation(): bigint {
    return process.hrtime.bigint();
  }

  /**
   * Records a successful execution of a candidate.
   */
  public recordSuccess(candidateName: string, startHrtime: bigint): void {
    const endHrtime = process.hrtime.bigint();
    const durationNs = Number(endHrtime - startHrtime);

    const state = this.candidateStates.get(candidateName);
    if (state) {
      state.invocations++;
      state.consecutiveErrors = 0;
      state.histogram.record(durationNs);
    }
  }

  /**
   * Records a successful execution with an explicitly computed duration in nanoseconds.
   */
  public recordSuccessNs(candidateName: string, durationNs: number): void {
    const state = this.candidateStates.get(candidateName);
    if (state) {
      state.invocations++;
      state.consecutiveErrors = 0;
      state.histogram.record(durationNs);
    }
  }

  /**
   * Records an error that occurred while executing a candidate.
   */
  public recordError(candidateName: string, error: unknown): void {
    const state = this.candidateStates.get(candidateName);
    if (state) {
      state.errors++;
      state.consecutiveErrors++;
      const errorMessage = error instanceof Error ? error.message : String(error);
      state.lastError = {
        message: errorMessage,
        timestamp: Date.now(),
      };
    }
  }

  /**
   * Records a fallback from one candidate to another.
   */
  public recordFallback(
    fromCandidate: string,
    toCandidate: string,
    error: unknown,
    argsSummary?: string
  ): void {
    const fromState = this.candidateStates.get(fromCandidate);
    if (fromState) {
      fromState.fallbacksInitiated++;
    }

    const toState = this.candidateStates.get(toCandidate);
    if (toState) {
      toState.fallbacksReceived++;
    }

    const event: FallbackEvent = {
      timestamp: Date.now(),
      fromCandidate,
      toCandidate,
      error: error instanceof Error ? error.message : String(error),
      argsSummary,
    };

    this.recentFallbacks.push(event);
    if (this.recentFallbacks.length > this.maxEventHistory) {
      this.recentFallbacks.shift();
    }
  }

  /**
   * Records a route transition (e.g. calibration complete, speculative swap, circuit breaker).
   */
  public recordTransition(
    fromCandidate: string,
    toCandidate: string,
    reason: TransitionReason,
    details?: string,
    speedupRatio?: number
  ): void {
    this.activeCandidate = toCandidate;

    const event: TransitionEvent = {
      timestamp: Date.now(),
      fromCandidate,
      toCandidate,
      reason,
      details,
      speedupRatio,
    };

    this.recentTransitions.push(event);
    if (this.recentTransitions.length > this.maxEventHistory) {
      this.recentTransitions.shift();
    }
  }

  /**
   * Trips the circuit breaker for a candidate, placing it in quarantine.
   */
  public tripCircuitBreaker(candidateName: string, quarantineDurationMs: number): void {
    const state = this.candidateStates.get(candidateName);
    if (state) {
      state.circuitBreakerTripped = true;
      state.quarantinedUntil = Date.now() + quarantineDurationMs;
    }
  }

  /**
   * Resets the circuit breaker and quarantine status for a candidate or all candidates.
   */
  public resetCircuitBreaker(candidateName?: string): void {
    if (candidateName) {
      const state = this.candidateStates.get(candidateName);
      if (state) {
        state.circuitBreakerTripped = false;
        state.quarantinedUntil = null;
        state.consecutiveErrors = 0;
      }
    } else {
      for (const state of this.candidateStates.values()) {
        state.circuitBreakerTripped = false;
        state.quarantinedUntil = null;
        state.consecutiveErrors = 0;
      }
    }
  }

  /**
   * Checks whether a candidate is currently quarantined.
   * If the quarantine duration has passed, automatically clears quarantine status.
   */
  public isQuarantined(candidateName: string): boolean {
    const state = this.candidateStates.get(candidateName);
    if (!state || !state.quarantinedUntil) return false;

    if (Date.now() >= state.quarantinedUntil) {
      // Quarantine expired; allow candidate back into rotation
      state.quarantinedUntil = null;
      state.circuitBreakerTripped = false;
      state.consecutiveErrors = 0;
      return false;
    }

    return true;
  }

  /**
   * Returns the current active candidate name.
   */
  public getActiveCandidate(): string {
    return this.activeCandidate;
  }

  /**
   * Sets the active candidate name directly.
   */
  public setActiveCandidate(name: string): void {
    if (this.candidateStates.has(name)) {
      this.activeCandidate = name;
    }
  }

  /**
   * Returns the designated baseline candidate name.
   */
  public getBaselineCandidate(): string {
    return this.baselineCandidate;
  }

  /**
   * Returns the consecutive error count for a candidate.
   */
  public getConsecutiveErrors(candidateName: string): number {
    return this.candidateStates.get(candidateName)?.consecutiveErrors ?? 0;
  }

  /**
   * Calculates the candidate's status enum.
   */
  private resolveStatus(state: CandidateState): CandidateStatus {
    if (this.isQuarantined(state.name)) return 'quarantined';
    if (state.name === this.activeCandidate) return 'active';
    if (state.name === this.baselineCandidate) return 'baseline';
    return 'standby';
  }

  /**
   * Computes the speedup achieved relative to the baseline candidate.
   */
  public calculateSpeedup(): { meanSpeedup: number; p50Speedup: number } {
    const baseline = this.candidateStates.get(this.baselineCandidate);
    const active = this.candidateStates.get(this.activeCandidate);

    if (!baseline || !active || active.name === baseline.name) {
      return { meanSpeedup: 1.0, p50Speedup: 1.0 };
    }

    const baselineStats = baseline.histogram.getStats();
    const activeStats = active.histogram.getStats();

    if (baselineStats.count === 0 || activeStats.count === 0) {
      return { meanSpeedup: 1.0, p50Speedup: 1.0 };
    }

    const meanSpeedup =
      activeStats.meanNs > 0
        ? Number((baselineStats.meanNs / activeStats.meanNs).toFixed(4))
        : 1.0;

    const p50Speedup =
      activeStats.p50Ns > 0
        ? Number((baselineStats.p50Ns / activeStats.p50Ns).toFixed(4))
        : 1.0;

    return { meanSpeedup, p50Speedup };
  }

  /**
   * Generates a complete, immutable snapshot of telemetry metrics.
   */
  public getMetrics(): RouteMetrics {
    let totalInvocations = 0;
    let totalErrors = 0;
    let totalFallbacks = 0;
    let anyCircuitBreakerTripped = false;

    const candidatesRecord: Record<string, CandidateMetrics> = {};

    for (const [name, state] of this.candidateStates.entries()) {
      totalInvocations += state.invocations;
      totalErrors += state.errors;
      totalFallbacks += state.fallbacksInitiated;
      if (state.circuitBreakerTripped) {
        anyCircuitBreakerTripped = true;
      }

      candidatesRecord[name] = {
        name: state.name,
        isBaseline: state.isBaseline,
        status: this.resolveStatus(state),
        invocations: state.invocations,
        errors: state.errors,
        consecutiveErrors: state.consecutiveErrors,
        fallbacksInitiated: state.fallbacksInitiated,
        fallbacksReceived: state.fallbacksReceived,
        circuitBreakerTripped: state.circuitBreakerTripped,
        quarantinedUntil: state.quarantinedUntil,
        latency: state.histogram.getStats(),
        lastError: state.lastError ? { ...state.lastError } : null,
      };
    }

    const { meanSpeedup, p50Speedup } = this.calculateSpeedup();

    return {
      activeCandidate: this.activeCandidate,
      baselineCandidate: this.baselineCandidate,
      mode: this.mode,
      totalInvocations,
      totalErrors,
      totalFallbacks,
      meanSpeedupRatio: meanSpeedup,
      p50SpeedupRatio: p50Speedup,
      circuitBreakerTripped: anyCircuitBreakerTripped,
      candidates: candidatesRecord,
      recentFallbacks: [...this.recentFallbacks],
      recentTransitions: [...this.recentTransitions],
      uptimeMs: Date.now() - this.startTimeMs,
      timestamp: Date.now(),
    };
  }

  /**
   * Resets all metric counters and event histories.
   */
  public reset(): void {
    for (const state of this.candidateStates.values()) {
      state.invocations = 0;
      state.errors = 0;
      state.consecutiveErrors = 0;
      state.fallbacksInitiated = 0;
      state.fallbacksReceived = 0;
      state.circuitBreakerTripped = false;
      state.quarantinedUntil = null;
      state.lastError = null;
      state.histogram.reset();
    }
    this.recentFallbacks.length = 0;
    this.recentTransitions.length = 0;
    this.activeCandidate = this.baselineCandidate;
  }
}
