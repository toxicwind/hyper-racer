/**
 * HyperRacer - Universal High-Performance Algorithm Racing & Benchmarking Engine
 * Comprehensive Type Definitions and System Interfaces
 */

// ============================================================================
// Timer Types
// ============================================================================

export type TimerType = 'bun' | 'hrtime' | 'performance';

export interface TimerProvider {
  /** Descriptive identifier of the underlying monotonic clock */
  readonly name: string;
  /** Runtime engine category supplying this timer */
  readonly type: TimerType;
  /** Estimated nominal resolution in nanoseconds */
  readonly resolutionNs: number;
  /** Read current monotonic timestamp in nanoseconds */
  now(): bigint | number;
  /** Calculate elapsed duration in nanoseconds between start and end timestamps */
  diff(start: bigint | number, end: bigint | number): number;
}

// ============================================================================
// Garbage Collection & Memory Profiling Types
// ============================================================================

export type GCType = 'bun' | 'v8' | 'heuristic' | 'none';

export interface MemorySnapshot {
  /** Timestamp (epoch ms) when the snapshot was recorded */
  timestamp: number;
  /** Resident Set Size in bytes */
  rss: number;
  /** Total V8/JSC heap allocated in bytes */
  heapTotal: number;
  /** Actually utilized V8/JSC heap in bytes */
  heapUsed: number;
  /** Memory bound to V8/JSC C++ external objects in bytes */
  external: number;
  /** Memory allocated for ArrayBuffers and SharedArrayBuffers in bytes */
  arrayBuffers: number;
}

export interface MemoryDelta {
  /** RSS difference in bytes (after - before) */
  rss: number;
  /** HeapTotal difference in bytes */
  heapTotal: number;
  /** HeapUsed difference in bytes */
  heapUsed: number;
  /** External memory difference in bytes */
  external: number;
  /** ArrayBuffers difference in bytes */
  arrayBuffers: number;
}

export interface GCController {
  /** Indicates whether a manual full GC capability is exposed by the host runtime */
  readonly available: boolean;
  /** The identified GC management mechanism */
  readonly type: GCType;
  /**
   * Triggers a synchronous or near-synchronous full garbage collection cycle.
   * In Bun: Bun.gc(true).
   * In Node.js: global.gc(true) if --expose-gc is enabled.
   * Fallback: Generational heap pressure cycle.
   */
  run(): Promise<boolean> | boolean;
  /**
   * Suspends execution briefly, flushes pending microtasks, and allows background
   * JIT compilation and GC threads to quiesce before timing begins.
   */
  stabilize(delayMs?: number): Promise<void>;
  /** Capture current memory allocation metrics */
  getMemoryUsage(): MemorySnapshot;
  /** Compute signed byte delta between two memory snapshots */
  calculateDelta(before: MemorySnapshot, after: MemorySnapshot): MemoryDelta;
}

// ============================================================================
// Statistical Analysis & Outlier Types
// ============================================================================

export type OutlierMethod = 'iqr' | 'hampel' | 'none';

export interface HistogramBucket {
  /** Lower bound of bucket in nanoseconds */
  fromNs: number;
  /** Upper bound of bucket in nanoseconds */
  toNs: number;
  /** Number of samples falling within this interval */
  count: number;
  /** Relative percentage of total filtered samples (0 - 100) */
  percentage: number;
}

export interface StatsReport {
  /** Number of iterations scheduled */
  iterations: number;
  /** Total number of measured samples collected */
  sampleCount: number;
  /** Number of anomalous samples excluded by the active outlier detector */
  outlierCount: number;
  /** Sum of all filtered sample durations in nanoseconds */
  totalTimeNs: number;
  /** Absolute minimum execution time in nanoseconds */
  minNs: number;
  /** Absolute maximum execution time in nanoseconds */
  maxNs: number;
  /** Arithmetic mean in nanoseconds */
  meanNs: number;
  /** 50th percentile (median) in nanoseconds */
  medianNs: number;
  /** Sample variance (s^2) */
  varianceNs: number;
  /** Sample standard deviation (s) in nanoseconds */
  stdDevNs: number;
  /** Standard Error of the Mean (SE = s / sqrt(N)) */
  standardErrorNs: number;
  /** Margin of Error at 95% confidence (t_crit * SE) */
  marginOfErrorNs: number;
  /** Relative margin of error expressed as a percentage of the mean (MoE / mean * 100) */
  relativeMarginOfErrorPct: number;
  /** Legacy alias of relativeMarginOfErrorPct, kept for reporter compatibility */
  marginOfErrorPct: number;
  /** 95% Confidence Interval bounds: [mean - MoE, mean + MoE] in nanoseconds */
  confidenceInterval95: [number, number];
  /** 25th percentile (Q1) */
  p25Ns: number;
  /** 50th percentile (Q2 / Median) */
  p50Ns: number;
  /** 75th percentile (Q3) */
  p75Ns: number;
  /** 90th percentile */
  p90Ns: number;
  /** 95th percentile */
  p95Ns: number;
  /** 99th percentile */
  p99Ns: number;
  /** Interquartile Range (Q3 - Q1) in nanoseconds */
  iqrNs: number;
  /** Calculated throughput in operations per second (1e9 / meanNs) */
  opsPerSec: number;
  /** Relative speedup compared to the fastest candidate (fastest.meanNs / this.meanNs) */
  speedupRelativeFastest: number;
  /** Relative speedup compared to the slowest baseline (slowest.meanNs / this.meanNs) */
  speedupRelativeSlowest: number;
  /** Frequency distribution histogram buckets */
  histogram: HistogramBucket[];
}

// ============================================================================
// Equivalence & Routing Options
// ============================================================================

export interface EquivalenceOptions<TReturn = unknown> {
  /** Whether to verify that all candidates yield functionally equivalent results */
  enabled?: boolean;
  /** Custom comparator function returning true if outputs match */
  comparator?: (a: TReturn, b: TReturn) => boolean;
  /** Use deep recursive structural equality instead of referential equality (default: true) */
  deep?: boolean;
  /** If true, throws an EquivalenceMismatchError when candidate outputs diverge */
  throwOnMismatch?: boolean;
}

export interface AdaptiveRouteOptions {
  /** Optional identifier for the adaptive routing policy */
  name?: string;
  /** Number of initial invocation samples to evaluate candidates before locking the optimal route */
  sampleBudget?: number;
  /** Epsilon-greedy exploration probability (0 - 1) to periodically probe alternative routes */
  explorationProbability?: number;
  /** Invocations between recalibration checks to account for workload or hardware drift */
  recalibrationInterval?: number;
  /** Minimum statistical confidence required before committing to the leading candidate */
  confidenceThreshold?: number;
  /** Dynamic learning rate for exponential moving average latency tracking */
  learningRate?: number;
  /** Maximum fraction of budget allocated to warm-up */
  maxWarmupRatio?: number;
  /** Total maximum time budget in milliseconds for adaptive discovery */
  budgetMs?: number;
  /** Target sample size for statistical significance */
  sampleSize?: number;
  /** Custom timer provider for adaptive routing profiling */
  timer?: TimerProvider;
  /** Callback triggered whenever the active route updates */
  onRouteSelected?: (winnerName: string, result: CandidateResult) => void;
}

// ============================================================================
// Candidate Definition Types
// ============================================================================

/**
 * Single-input candidate function, as consumed by HyperRacer.race().
 */
export type CandidateFunction<TInput = unknown, TOutput = unknown> = (
  input: TInput,
) => TOutput | Promise<TOutput>;

export type CandidateFn<TArgs extends unknown[] = unknown[], TReturn = unknown> = (
  ...args: TArgs
) => TReturn | Promise<TReturn>;

export interface CandidateObject<TArgs extends unknown[] = unknown[], TReturn = unknown> {
  /** Unique, human-readable name of the algorithm candidate */
  name: string;
  /** The executable synchronous or asynchronous candidate implementation */
  fn: CandidateFn<TArgs, TReturn>;
  /** Optional detailed documentation of the implementation approach */
  description?: string;
  /** Semantic categorization tags (e.g. ['bitwise', 'simd', 'regex']) */
  tags?: string[];
  /** Arbitrary domain-specific metadata */
  metadata?: Record<string, unknown>;
}

export type Candidate<TArgs extends unknown[] = unknown[], TReturn = unknown> =
  | CandidateFn<TArgs, TReturn>
  | CandidateObject<TArgs, TReturn>;

export interface NormalizedCandidate<TArgs extends unknown[] = unknown[], TReturn = unknown> {
  name: string;
  fn: CandidateFn<TArgs, TReturn>;
  isAsync: boolean;
  description?: string;
  tags: string[];
  metadata: Record<string, unknown>;
}

// ============================================================================
// Execution & Benchmark Options
// ============================================================================

export interface RaceProgress {
  phase: 'warmup' | 'calibration' | 'measuring' | 'finalizing';
  candidateName: string;
  candidateIndex: number;
  totalCandidates: number;
  completedIterations: number;
  totalIterations: number;
  percentage: number;
  currentOpsPerSec?: number;
}

export interface RaceOptions<TInput = unknown, TOutput = unknown> {
  /** Optional suite title for CLI reports and JSON exports */
  title?: string;
  /**
   * Explicit sample iteration count per candidate.
   * If omitted and calibration is enabled, automatically calibrated based on targetTimeMs.
   */
  iterations?: number;
  /**
   * Number of unmeasured warm-up iterations executed before timing begins
   * to prime JIT compiler optimization tiers (TurboFan/DFG/FTL) and inline caches.
   * Default: 10
   */
  warmup?: number;
  /**
   * Automatically scale iteration count to achieve target measurement duration.
   * Default: true
   */
  calibration?: boolean;
  /** Target measurement duration per candidate in milliseconds during auto-calibration (default: 100ms) */
  targetTimeMs?: number;
  /** Hard floor for iteration count during auto-calibration (default: 20) */
  minIterations?: number;
  /** Hard ceiling for iteration count during auto-calibration (default: 1,000,000) */
  maxIterations?: number;
  /**
   * Benchmark execution sequence:
   * - 'interleaved': Candidates alternate every iteration or batch to equalize thermal and background noise.
   * - 'isolated': Candidates execute their full iteration sequence independently.
   * Default: 'interleaved'
   */
  executionMode?: 'interleaved' | 'isolated';
  /** Batch size for interleaved cycling (default: 1) */
  batchSize?: number;
  /** Force garbage collection between candidates or batches (default: true) */
  forceGC?: boolean;
  /** Quiescence delay in milliseconds after GC to allow hardware/threads to settle (default: 10ms) */
  stabilizationDelayMs?: number;
  /** Statistical outlier exclusion algorithm (default: 'iqr') */
  outlierMethod?: OutlierMethod;
  /** Outlier multiplier (default: 1.5 for IQR, 3.0 for Hampel) */
  outlierThreshold?: number;
  /**
   * Arguments passed to each candidate invocation.
   * Can be a static tuple or a dynamic factory returning arguments for each run.
   */
  args?: TInput | (() => TInput | Promise<TInput>);
  /**
   * Deep-clone input arguments using structuredClone before each run
   * to guard against in-place mutations biasing subsequent candidates.
   * Default: false
   */
  cloneArgs?: boolean;
  /**
   * Number of unmeasured warm-up iterations executed before timing begins
   * (race engine). Default: 200
   */
  warmupIterations?: number;
  /** Minimum measurement window per candidate in milliseconds. Default: 500 */
  maxTimeMs?: number;
  /** Run functional equivalence verification against the baseline. Default: true */
  checkEquivalence?: boolean;
  /** Explicit inputs fed to each candidate; falls back to fuzzed inputs when empty */
  testInputs?: TInput[];
  /** Number of fuzzed inputs to generate when testInputs is omitted. Default: 20 */
  fuzzCount?: number;
  /** Dynamic input factory: inputGenerator(index) -> input */
  inputGenerator?: (index: number) => TInput;
  /** Custom output comparator for equivalence checks */
  comparator?: (a: TOutput, b: TOutput) => boolean;
  /** Functional equivalence verification settings */
  equivalence?: EquivalenceOptions<TOutput>;
  /** Custom high-resolution timer provider (defaults to auto-detected best timer) */
  timer?: TimerProvider;
  /** Custom garbage collector controller (defaults to auto-detected runtime controller) */
  gc?: GCController;
  /** AbortSignal for cooperative cancellation of long-running races */
  signal?: AbortSignal;
  /** Streaming progress reporter callback */
  onProgress?: (progress: RaceProgress) => void;
}

// ============================================================================
// Results & Summary Types
// ============================================================================

export interface EquivalenceStatus {
  /** Whether the candidate's outputs matched the baseline */
  passed: boolean;
  /** Human-readable detail (or 'Skipped equivalence check.') */
  message?: string;
}

export interface CandidateResult {
  /** Candidate name */
  name: string;
  /** 1-based rank by ops/sec (1 = fastest) */
  rank: number;
  /** Comprehensive statistical performance report */
  stats: StatsReport;
  /** ops/sec relative to the slowest candidate */
  speedup: number;
  /** ops/sec of the winner relative to this candidate */
  slowdown: number;
  /** True for the fastest candidate */
  isWinner: boolean;
  /** True for the slowest candidate */
  isSlowest: boolean;
  /** Result of functional equivalence check against the baseline */
  equivalence: EquivalenceStatus;
}

export interface SystemSpecs {
  /** Host runtime identifier */
  runtime: string;
  /** Runtime engine version string */
  runtimeVersion: string;
  /** OS type + release */
  os: string;
  /** CPU architecture */
  arch: string;
  /** CPU model string */
  cpuModel: string;
  /** Logical CPU core count */
  cpuCores: number;
  /** Total system memory in bytes */
  memoryTotalBytes: number;
}

export interface RaceSuiteResult {
  /** Race title */
  title: string;
  /** ISO-8601 timestamp of race completion */
  timestamp: string;
  /** Host system specifications */
  system: SystemSpecs;
  /** Fastest candidate */
  winner: CandidateResult;
  /** Slowest candidate */
  slowest: CandidateResult;
  /** All candidates, sorted fastest-first */
  candidates: CandidateResult[];
}

export interface CIRegressionThresholds {
  /** Max allowed throughput drop (%) before flagging a regression */
  maxThroughputDropPct: number;
  /** Max allowed latency increase (%) before flagging a regression */
  maxLatencyIncreasePct: number;
}

export interface CIDiffItem {
  candidateName: string;
  baselineOps: number;
  currentOps: number;
  deltaPct: number;
  regressed: boolean;
  improved: boolean;
}

export interface CIComparisonResult {
  passed: boolean;
  suiteTitle: string;
  summary: string;
  diffs: CIDiffItem[];
}

export interface RuntimeInfo {
  /** Host runtime identifier */
  runtime: 'bun' | 'node' | 'browser' | 'unknown';
  /** Runtime engine version string (e.g. '1.1.20', 'v20.12.0') */
  version: string;
  /** Operating system platform */
  platform: string;
  /** Hardware architecture (e.g. 'x64', 'arm64') */
  arch: string;
  /** CPU model identifier if retrievable from host */
  cpuModel?: string;
  /** Monotonic timer provider name */
  timerProvider: string;
  /** Garbage collection mechanism active */
  gcType: GCType;
}

export interface PairwiseComparison {
  candidateA: string;
  candidateB: string;
  faster: string;
  slower: string;
  /** Speedup ratio (slower.meanNs / faster.meanNs) */
  ratio: number;
  /** Percentage difference between means */
  percentDifference: number;
  /** Whether the performance gap is statistically significant at alpha = 0.05 */
  statisticallySignificant: boolean;
  /** Welch's two-sample t-statistic */
  tStatistic?: number;
  /** Estimated p-value */
  pValue?: number;
}

export interface ComparisonMatrix {
  fastestName: string;
  slowestName: string;
  pairwise: PairwiseComparison[];
  relativeRanks: Array<{
    name: string;
    rank: number;
    opsPerSec: number;
    meanNs: number;
    speedup: number;
  }>;
}

export interface TableFormatOptions {
  /** Include detailed percentile breakdown columns (p25, p75, p90, p95, p99) */
  includePercentiles?: boolean;
  /** Include memory delta column */
  includeMemory?: boolean;
  /** Include miniature ASCII distribution histogram */
  includeHistogram?: boolean;
  /** Enable ANSI color styling in terminal output */
  colors?: boolean;
  /** Forced unit of time (default: 'auto' scales to ns, us, ms, s) */
  unit?: 'auto' | 'ns' | 'us' | 'ms' | 's';
}

export interface RaceSummary<TArgs extends unknown[] = unknown[], TReturn = unknown> {
  /** Optional benchmark title */
  title?: string;
  /** Timestamp when race finished */
  timestamp: number;
  /** Host environment telemetry */
  runtime: RuntimeInfo;
  /** Race options applied */
  options: Readonly<RaceOptions<TArgs, TReturn>>;
  /** Ordered candidate benchmark outcomes */
  results: CandidateResult[];
  /** The fastest candidate result */
  fastest: CandidateResult;
  /** The slowest candidate result */
  slowest: CandidateResult;
  /** Cross-candidate comparisons and relative speedup matrix */
  comparison: ComparisonMatrix;
  /** Format a production-grade ASCII results table for CLI output */
  formatTable(options?: TableFormatOptions): string;
  /** Export structured JSON representation */
  toJSON(): Record<string, unknown>;
}
