/**
 * hyper-racer: Speculative Route Optimizer & Adaptive Production Proxy
 * Provides autonomous candidate racing (eager, background, speculative),
 * near-zero proxy dispatch overhead, and resilient circuit breaker fallbacks.
 */

import {
  TelemetryRecorder,
  RouteMetrics,
  TransitionEvent,
  FallbackEvent,
} from './telemetry.js';

export type AdaptiveMode = 'eager' | 'background' | 'speculative';

export type CandidateFn<TArgs extends any[], TReturn> = (
  ...args: TArgs
) => TReturn | Promise<TReturn>;

export interface CandidateDefinition<TArgs extends any[], TReturn> {
  name: string;
  fn: CandidateFn<TArgs, TReturn>;
  isBaseline?: boolean;
  weight?: number;
}

export type CandidateInput<TArgs extends any[], TReturn> =
  | Record<string, CandidateFn<TArgs, TReturn>>
  | Array<CandidateDefinition<TArgs, TReturn>>;

export interface AdaptiveRouteOptions<TArgs extends any[]> {
  /**
   * Routing and optimization strategy:
   * - 'eager': Calibrates on startup / first N calls, locks into fastest route with near-zero proxy overhead.
   * - 'background': Starts with safe baseline, races asynchronously in background, hot-swaps to winner.
   * - 'speculative': Periodically re-evaluates candidates (e.g. every 10,000 calls) to adapt to changing workloads.
   * Default: 'eager'
   */
  mode?: AdaptiveMode;

  /**
   * Name of the designated baseline candidate. Must match a candidate name.
   * If not provided, the candidate with isBaseline: true or the first candidate is used.
   */
  baseline?: string;

  /**
   * Number of calibration calls to perform per candidate during calibration.
   * Default: 10
   */
  calibrationCalls?: number;

  /**
   * Optional sample arguments to execute upfront calibration or background races
   * without waiting for live traffic.
   */
  sampleArgs?: TArgs | (() => TArgs);

  /**
   * Interval (in invocations) between speculative re-evaluations.
   * Used when mode is 'speculative'.
   * Default: 10,000
   */
  speculativeInterval?: number;

  /**
   * Number of calls during speculative exploration window where alternative candidates are tested.
   * Default: 20
   */
  speculativeWindowSize?: number;

  /**
   * Minimum speedup ratio (e.g. 1.05 = 5% faster) required to justify switching routes.
   * Prevents thrashing between candidates with statistically indistinguishable performance.
   * Default: 1.05
   */
  minSpeedupThreshold?: number;

  /**
   * Number of consecutive errors before the circuit breaker trips for a candidate.
   * Default: 3
   */
  circuitBreakerThreshold?: number;

  /**
   * Duration in milliseconds to quarantine a candidate after circuit breaker trips.
   * Default: 30,000 (30s)
   */
  circuitBreakerCooldownMs?: number;

  /**
   * Whether to automatically fall back to the baseline candidate when an active candidate throws.
   * Default: true
   */
  fallbackOnException?: boolean;

  /**
   * Sampling rate for steady-state telemetry latency tracking (0.0 to 1.0).
   * 1.0 = record every call. For ultra-high throughput paths, e.g. 0.05 or 0.1 reduces hrtime overhead.
   * Default: 1.0
   */
  telemetrySamplingRate?: number;

  /**
   * Callback invoked when the active route changes.
   */
  onRouteChange?: (event: TransitionEvent) => void;

  /**
   * Callback invoked when a circuit breaker trips or resets.
   */
  onCircuitBreakerTrip?: (candidateName: string, quarantinedUntil: number) => void;

  /**
   * Callback invoked when a fallback occurs.
   */
  onFallback?: (event: FallbackEvent) => void;
}

export interface AdaptiveRouteFunction<TArgs extends any[], TReturn> {
  (...args: TArgs): TReturn | Promise<TReturn>;

  /**
   * Retrieves an in-memory telemetry snapshot of invocation counts, latencies,
   * speedup ratios, circuit breaker states, and recent transitions.
   */
  getMetrics(): RouteMetrics;

  /**
   * Returns the name of the currently active winning route.
   */
  getActiveRoute(): string;

  /**
   * Returns the name of the designated safe baseline candidate.
   */
  getBaselineRoute(): string;

  /**
   * Manually locks the router to a specific candidate, overriding automated selection.
   */
  forceRoute(candidateName: string): void;

  /**
   * Triggers a fresh calibration race across all healthy candidates.
   */
  recalibrate(): Promise<void> | void;

  /**
   * Resets all metric counters and histogram buckets.
   */
  resetMetrics(): void;

  /**
   * Checks whether the circuit breaker is currently tripped for the active or any candidate.
   */
  isCircuitBreakerTripped(): boolean;

  /**
   * Resets circuit breaker quarantine for a specific candidate or all candidates.
   */
  resetCircuitBreaker(candidateName?: string): void;

  /**
   * Disposes background tasks, timers, and cleans up route resources.
   */
  dispose(): void;
}

function isPromise<T>(value: unknown): value is Promise<T> {
  return (
    value !== null &&
    typeof value === 'object' &&
    typeof (value as Record<string, unknown>).then === 'function'
  );
}

/**
 * Creates an adaptive production proxy wrapping competing algorithm implementations.
 * Seamlessly races candidates in 'eager', 'background', or 'speculative' modes,
 * locks into the fastest route with near-zero proxy overhead, and provides
 * robust circuit breaker resilience with automatic fallback to baseline.
 */
export function createAdaptiveRoute<TArgs extends any[], TReturn>(
  candidatesInput: CandidateInput<TArgs, TReturn>,
  options: AdaptiveRouteOptions<TArgs> = {}
): AdaptiveRouteFunction<TArgs, TReturn> {
  const mode: AdaptiveMode = options.mode || 'eager';
  const calibrationCalls = Math.max(1, options.calibrationCalls || 10);
  const speculativeInterval = Math.max(10, options.speculativeInterval || 10000);
  const speculativeWindowSize = Math.max(2, options.speculativeWindowSize || 20);
  const minSpeedupThreshold = Math.max(1.0, options.minSpeedupThreshold || 1.05);
  const circuitBreakerThreshold = Math.max(1, options.circuitBreakerThreshold || 3);
  const circuitBreakerCooldownMs = Math.max(100, options.circuitBreakerCooldownMs || 30000);
  const fallbackOnException = options.fallbackOnException !== false;
  const telemetrySamplingRate = options.telemetrySamplingRate ?? 1.0;

  // 1. Normalize candidates into internal Map
  const candidateMap = new Map<string, CandidateDefinition<TArgs, TReturn>>();
  const candidateNames: string[] = [];
  let baselineName = options.baseline;

  if (Array.isArray(candidatesInput)) {
    for (const def of candidatesInput) {
      candidateMap.set(def.name, def);
      candidateNames.push(def.name);
      if (def.isBaseline && !baselineName) {
        baselineName = def.name;
      }
    }
  } else {
    for (const [name, fn] of Object.entries(candidatesInput)) {
      const def: CandidateDefinition<TArgs, TReturn> = { name, fn };
      candidateMap.set(name, def);
      candidateNames.push(name);
    }
  }

  if (candidateNames.length === 0) {
    throw new Error('createAdaptiveRoute requires at least one candidate implementation.');
  }

  if (!baselineName || !candidateMap.has(baselineName)) {
    baselineName = candidateNames[0];
  }
  if (baselineName === undefined || !candidateMap.has(baselineName)) {
    throw new Error('createAdaptiveRoute requires at least one candidate implementation.');
  }
  // Narrowed once: closures below capture this const, not the mutable let above.
  const resolvedBaselineName: string = baselineName;

  const baselineCandidate = candidateMap.get(resolvedBaselineName)!;
  let activeCandidate = baselineCandidate;
  let activeFn = baselineCandidate.fn;

  // 2. Initialize in-memory telemetry recorder
  const telemetry = new TelemetryRecorder(candidateNames, resolvedBaselineName, mode);

  // 3. Router state machine
  type RouterState = 'calibrating' | 'steady' | 'speculating' | 'background_racing' | 'disposed';
  let state: RouterState = 'calibrating';
  let invocationCount = 0;
  let calibrationIndex = 0;
  const totalCalibrationCalls = calibrationCalls * candidateNames.length;

  // Calibration and speculation latency sample arrays
  const roundRobinSamples = new Map<string, number[]>();
  for (const name of candidateNames) {
    roundRobinSamples.set(name, []);
  }

  /**
   * Evaluates calibration or speculation samples to determine the fastest healthy route.
   */
  function evaluateWinner(
    samplesMap: Map<string, number[]>,
    currentWinnerName: string
  ): string {
    let bestName = resolvedBaselineName;
    let bestP50 = Infinity;

    for (const [name, times] of samplesMap.entries()) {
      if (telemetry.isQuarantined(name)) continue;
      if (times.length === 0) continue;

      const sorted = [...times].sort((a, b) => a - b);
      const median = sorted[Math.floor(sorted.length / 2)]!;

      if (median < bestP50) {
        bestP50 = median;
        bestName = name;
      }
    }

    // Verify minimum speedup threshold against current winner
    const currentTimes = samplesMap.get(currentWinnerName) || [];
    if (currentTimes.length > 0) {
      const sortedCurrent = [...currentTimes].sort((a, b) => a - b);
      const currentMedian = sortedCurrent[Math.floor(sortedCurrent.length / 2)]!;

      // If the candidate isn't significantly faster, stay on current winner
      if (currentMedian / bestP50 < minSpeedupThreshold) {
        return currentWinnerName;
      }
    }

    return bestName;
  }

  /**
   * Atomically switches active dispatch function to the new candidate.
   */
  function switchTo(newCandidateName: string, reason: any, details?: string): void {
    const fromName = activeCandidate.name;
    const toDef = candidateMap.get(newCandidateName);
    if (!toDef) return;

    activeCandidate = toDef;
    activeFn = toDef.fn;
    telemetry.setActiveCandidate(newCandidateName);

    const speedup = telemetry.calculateSpeedup().p50Speedup;
    telemetry.recordTransition(fromName, newCandidateName, reason, details, speedup);

    if (options.onRouteChange) {
      options.onRouteChange({
        timestamp: Date.now(),
        fromCandidate: fromName,
        toCandidate: newCandidateName,
        reason,
        details,
        speedupRatio: speedup,
      });
    }
  }

  /**
   * Handles candidate runtime error, circuit breaker tripping, and safe fallback.
   */
  function handleCandidateError(
    failedName: string,
    err: unknown,
    args: TArgs
  ): TReturn | Promise<TReturn> {
    telemetry.recordError(failedName, err);
    const consecutive = telemetry.getConsecutiveErrors(failedName);

    // Trip circuit breaker if consecutive errors meet threshold
    if (consecutive >= circuitBreakerThreshold) {
      telemetry.tripCircuitBreaker(failedName, circuitBreakerCooldownMs);
      if (options.onCircuitBreakerTrip) {
        options.onCircuitBreakerTrip(failedName, Date.now() + circuitBreakerCooldownMs);
      }

      // If the failing candidate was active, immediately swap to baseline
      if (activeCandidate.name === failedName) {
        switchTo(
          resolvedBaselineName,
          'circuit_breaker',
          'Consecutive errors (' + consecutive + ') reached threshold (' + circuitBreakerThreshold + ')'
        );
      }
    }

    // Resilient fallback to safe baseline
    if (fallbackOnException && failedName !== resolvedBaselineName) {
      telemetry.recordFallback(failedName, resolvedBaselineName, err);
      if (options.onFallback) {
        options.onFallback({
          timestamp: Date.now(),
          fromCandidate: failedName,
          toCandidate: resolvedBaselineName,
          error: err instanceof Error ? err.message : String(err),
        });
      }
      return baselineCandidate.fn(...args);
    }

    throw err;
  }

  // 4. Initial Upfront Race (if sampleArgs are provided)
  if (options.sampleArgs) {
    const getArgs = (): TArgs =>
      typeof options.sampleArgs === 'function'
        ? (options.sampleArgs as () => TArgs)()
        : (options.sampleArgs as TArgs);

    if (mode === 'eager' || mode === 'speculative') {
      try {
        const samples = new Map<string, number[]>();
        for (const name of candidateNames) {
          samples.set(name, []);
          const def = candidateMap.get(name)!;

          // Warmup iterations for JIT compilation
          for (let w = 0; w < 3; w++) {
            def.fn(...getArgs());
          }

          // Benchmark iterations
          for (let c = 0; c < calibrationCalls; c++) {
            const start = process.hrtime.bigint();
            const res = def.fn(...getArgs());
            if (isPromise(res)) {
              throw new Error('Async candidate passed in sampleArgs sync eager path.');
            }
            const duration = Number(process.hrtime.bigint() - start);
            samples.get(name)!.push(duration);
            telemetry.recordSuccessNs(name, duration);
          }
        }

        const winner = evaluateWinner(samples, resolvedBaselineName);
        switchTo(winner, 'initial_eager', 'Upfront sample calibration completed');
        state = 'steady';
      } catch {
        // Fall back to live calibration if execution threw or was asynchronous
        state = 'calibrating';
      }
    } else if (mode === 'background') {
      state = 'steady'; // Serve from baseline immediately
      queueMicrotask(async () => {
        try {
          const samples = new Map<string, number[]>();
          for (const name of candidateNames) {
            samples.set(name, []);
            const def = candidateMap.get(name)!;

            // Warmup iterations
            for (let w = 0; w < 3; w++) {
              await def.fn(...getArgs());
            }

            // Benchmark iterations
            for (let c = 0; c < calibrationCalls; c++) {
              const start = process.hrtime.bigint();
              await def.fn(...getArgs());
              const duration = Number(process.hrtime.bigint() - start);
              samples.get(name)!.push(duration);
              telemetry.recordSuccessNs(name, duration);
            }
          }

          const winner = evaluateWinner(samples, resolvedBaselineName);
          if (winner !== resolvedBaselineName) {
            switchTo(winner, 'initial_background', 'Background sample race completed');
          }
        } catch {
          // If background race encountered error, stay on baseline
        }
      });
    }
  } else if (mode === 'background') {
    // Background mode without sampleArgs: start immediately on baseline
    state = 'steady';
  }

  // 5. Callable proxy function
  const adaptiveRoute = function (...args: TArgs): TReturn | Promise<TReturn> {
    if (state === 'disposed') {
      return activeFn(...args);
    }

    invocationCount++;

    // --- PHASE A: EAGER LIVE TRAFFIC CALIBRATION ---
    if (state === 'calibrating' && (mode === 'eager' || mode === 'speculative')) {
      const candidateIdx = calibrationIndex % candidateNames.length;
      const testCandidateName = candidateNames[candidateIdx]!;
      const testDef = candidateMap.get(testCandidateName)!;
      calibrationIndex++;

      const shouldRecord = Math.random() <= telemetrySamplingRate;
      const start = shouldRecord ? process.hrtime.bigint() : 0n;

      try {
        const result = testDef.fn(...args);

        if (isPromise<TReturn>(result)) {
          return result
            .then((val) => {
              if (shouldRecord) {
                const duration = Number(process.hrtime.bigint() - start);
                roundRobinSamples.get(testCandidateName)!.push(duration);
                telemetry.recordSuccessNs(testCandidateName, duration);
              }
              if (calibrationIndex >= totalCalibrationCalls) {
                const winner = evaluateWinner(roundRobinSamples, resolvedBaselineName);
                switchTo(winner, 'initial_eager', 'Live traffic calibration completed');
                state = 'steady';
              }
              return val;
            })
            .catch((err) => handleCandidateError(testCandidateName, err, args));
        }

        if (shouldRecord) {
          const duration = Number(process.hrtime.bigint() - start);
          roundRobinSamples.get(testCandidateName)!.push(duration);
          telemetry.recordSuccessNs(testCandidateName, duration);
        }

        if (calibrationIndex >= totalCalibrationCalls) {
          const winner = evaluateWinner(roundRobinSamples, resolvedBaselineName);
          switchTo(winner, 'initial_eager', 'Live traffic calibration completed');
          state = 'steady';
        }

        return result;
      } catch (err) {
        return handleCandidateError(testCandidateName, err, args);
      }
    }

    // --- PHASE B: SPECULATIVE WORKLOAD RE-EVALUATION TRIGGER ---
    if (mode === 'speculative' && state === 'steady') {
      if (invocationCount % speculativeInterval === 0) {
        state = 'speculating';
        calibrationIndex = 0;
        for (const name of candidateNames) {
          roundRobinSamples.set(name, []);
        }
      }
    }

    if (state === 'speculating') {
      // Filter out candidates currently in quarantine
      const eligible = candidateNames.filter((n) => !telemetry.isQuarantined(n));
      const testCandidateName = eligible[calibrationIndex % eligible.length] || resolvedBaselineName;
      const testDef = candidateMap.get(testCandidateName)!;
      calibrationIndex++;

      const start = process.hrtime.bigint();

      try {
        const result = testDef.fn(...args);

        if (isPromise<TReturn>(result)) {
          return result
            .then((val) => {
              const duration = Number(process.hrtime.bigint() - start);
              roundRobinSamples.get(testCandidateName)!.push(duration);
              telemetry.recordSuccessNs(testCandidateName, duration);

              if (calibrationIndex >= speculativeWindowSize) {
                const winner = evaluateWinner(roundRobinSamples, activeCandidate.name);
                if (winner !== activeCandidate.name) {
                  switchTo(
                    winner,
                    'speculation',
                    'Speculative re-evaluation found faster route for shifting workload (' + winner + ')'
                  );
                }
                state = 'steady';
              }
              return val;
            })
            .catch((err) => handleCandidateError(testCandidateName, err, args));
        }

        const duration = Number(process.hrtime.bigint() - start);
        roundRobinSamples.get(testCandidateName)!.push(duration);
        telemetry.recordSuccessNs(testCandidateName, duration);

        if (calibrationIndex >= speculativeWindowSize) {
          const winner = evaluateWinner(roundRobinSamples, activeCandidate.name);
          if (winner !== activeCandidate.name) {
            switchTo(
              winner,
              'speculation',
              'Speculative re-evaluation found faster route for shifting workload (' + winner + ')'
            );
          }
          state = 'steady';
        }

        return result;
      } catch (err) {
        return handleCandidateError(testCandidateName, err, args);
      }
    }

    // --- PHASE C: STEADY-STATE FAST PATH (Near-Zero Proxy Overhead) ---
    const shouldRecord = telemetrySamplingRate >= 1.0 || Math.random() <= telemetrySamplingRate;
    const start = shouldRecord ? process.hrtime.bigint() : 0n;

    try {
      const result = activeFn(...args);

      if (isPromise<TReturn>(result)) {
        return result
          .then((val) => {
            if (shouldRecord) {
              telemetry.recordSuccess(activeCandidate.name, start);
            }
            return val;
          })
          .catch((err) => handleCandidateError(activeCandidate.name, err, args));
      }

      if (shouldRecord) {
        telemetry.recordSuccess(activeCandidate.name, start);
      }
      return result;
    } catch (err) {
      return handleCandidateError(activeCandidate.name, err, args);
    }
  } as AdaptiveRouteFunction<TArgs, TReturn>;

  // 6. Attach instance management and telemetry methods
  adaptiveRoute.getMetrics = (): RouteMetrics => telemetry.getMetrics();

  adaptiveRoute.getActiveRoute = (): string => activeCandidate.name;

  adaptiveRoute.getBaselineRoute = (): string => resolvedBaselineName;

  adaptiveRoute.forceRoute = (candidateName: string): void => {
    if (!candidateMap.has(candidateName)) {
      throw new Error("Candidate '" + candidateName + "' does not exist in route.");
    }
    switchTo(candidateName, 'manual', 'Manually forced active route');
    state = 'steady';
  };

  adaptiveRoute.recalibrate = (): Promise<void> | void => {
    state = 'calibrating';
    calibrationIndex = 0;
    for (const name of candidateNames) {
      roundRobinSamples.set(name, []);
    }
  };

  adaptiveRoute.resetMetrics = (): void => {
    telemetry.reset();
  };

  adaptiveRoute.isCircuitBreakerTripped = (): boolean => {
    return telemetry.getMetrics().circuitBreakerTripped;
  };

  adaptiveRoute.resetCircuitBreaker = (candidateName?: string): void => {
    telemetry.resetCircuitBreaker(candidateName);
  };

  adaptiveRoute.dispose = (): void => {
    state = 'disposed';
  };

  return adaptiveRoute;
}
