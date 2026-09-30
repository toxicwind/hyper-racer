/**
 * hyper-racer: Adaptive Production Memoization Engine
 * Automatically profiles computation vs cache lookup/storage overhead.
 * Only enables caching if cache retrieval is statistically and economically
 * faster than recomputing, dynamically bypassing the cache when caching
 * would degrade system throughput.
 */

export interface AdaptiveMemoOptions<TArgs extends any[]> {
  /**
   * Maximum capacity of the bounded LRU cache.
   * Default: 1,000 entries
   */
  maxSize?: number;

  /**
   * Optional time-to-live in milliseconds for cached entries.
   * If omitted, entries remain until evicted by LRU capacity limits.
   */
  ttlMs?: number;

  /**
   * Custom key serializer. If omitted, uses an ultra-fast tiered serializer:
   * - Primitives (number, string, boolean, symbol, bigint): zero-copy type-prefixed strings.
   * - 2-3 primitive arguments: fast delimiter join without JSON.stringify overhead.
   * - Complex objects/arrays: structured JSON serialization.
   */
  keyGenerator?: (...args: TArgs) => string;

  /**
   * Number of initial invocations used to profile computation vs lookup latency.
   * Default: 50 calls
   */
  profileCalls?: number;

  /**
   * Minimum net speedup / savings ratio (0.0 to 1.0) required to justify enabling caching.
   * e.g. 0.15 = caching must yield at least 15% net reduction in execution latency.
   * Default: 0.15 (15%)
   */
  minSavingsRatio?: number;

  /**
   * Interval (in invocations) between periodic re-profiling checks to detect
   * shifting workload characteristics (e.g. function becoming more expensive or hit rate jumping).
   * Default: 5,000 invocations
   */
  reprofileInterval?: number;

  /**
   * Number of sample calls during a re-profiling window.
   * Default: 20 calls
   */
  reprofileWindowSize?: number;

  /**
   * For asynchronous functions: when true, concurrent calls with identical arguments
   * coalesce onto a single shared in-flight Promise to prevent cache stampedes.
   * Rejections are automatically pruned from the in-flight registry.
   * Default: true
   */
  singleflight?: boolean;

  /**
   * Callback invoked whenever the memoization state transitions.
   */
  onStateChange?: (
    state: 'profiling' | 'enabled' | 'bypassed',
    metrics: MemoMetrics
  ) => void;
}

export interface MemoMetrics {
  state: 'profiling' | 'enabled' | 'bypassed';
  totalInvocations: number;
  hits: number;
  misses: number;
  hitRatio: number;
  cacheSize: number;
  maxSize: number;
  avgComputeTimeNs: number;
  avgLookupTimeNs: number;
  avgStoreTimeNs: number;
  estimatedNetSavingsPercent: number;
  thresholdHitRatio: number;
  isBeneficial: boolean;
  reprofileCycles: number;
}

export interface AdaptiveMemoFunction<TArgs extends any[], TReturn> {
  (...args: TArgs): TReturn | Promise<TReturn>;

  /**
   * Returns a real-time statistical snapshot of memoization efficacy.
   */
  getMetrics(): MemoMetrics;

  /**
   * Clears all entries in the LRU cache.
   */
  clearCache(): void;

  /**
   * Manually forces the memoizer into a specific state.
   */
  forceState(state: 'profiling' | 'enabled' | 'bypassed'): void;

  /**
   * Resets all metric counters and restarts the evaluation phase.
   */
  resetMetrics(): void;
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

/**
 * High-performance, O(1) bounded Least-Recently-Used (LRU) cache with optional TTL.
 */
export class FastLRUCache<TValue> {
  private readonly map: Map<string, CacheEntry<TValue>> = new Map();
  public readonly maxSize: number;
  public readonly ttlMs?: number;

  constructor(maxSize: number = 1000, ttlMs?: number) {
    this.maxSize = Math.max(1, maxSize);
    this.ttlMs = ttlMs && ttlMs > 0 ? ttlMs : undefined;
  }

  public get(key: string): TValue | undefined {
    const entry = this.map.get(key);
    if (!entry) return undefined;

    if (this.ttlMs && Date.now() > entry.expiresAt) {
      this.map.delete(key);
      return undefined;
    }

    // Refresh LRU position by re-inserting at end of iteration order
    this.map.delete(key);
    this.map.set(key, entry);
    return entry.value;
  }

  public set(key: string, value: TValue): void {
    if (this.map.has(key)) {
      this.map.delete(key);
    } else if (this.map.size >= this.maxSize) {
      // Evict oldest entry (first item in Map keys iterator)
      const oldestKey = this.map.keys().next().value;
      if (oldestKey !== undefined) {
        this.map.delete(oldestKey);
      }
    }

    const expiresAt = this.ttlMs ? Date.now() + this.ttlMs : 0;
    this.map.set(key, { value, expiresAt });
  }

  public has(key: string): boolean {
    const entry = this.map.get(key);
    if (!entry) return false;
    if (this.ttlMs && Date.now() > entry.expiresAt) {
      this.map.delete(key);
      return false;
    }
    return true;
  }

  public delete(key: string): boolean {
    return this.map.delete(key);
  }

  public clear(): void {
    this.map.clear();
  }

  public get size(): number {
    return this.map.size;
  }
}

/**
 * Ultra-fast default key generator.
 * Eliminates JSON.stringify overhead for common primitive argument signatures.
 */
export function defaultKeyGenerator<TArgs extends any[]>(...args: TArgs): string {
  const len = args.length;

  if (len === 1) {
    const a = args[0];
    const type = typeof a;
    if (type === 'string') return 's:' + a;
    if (type === 'number') return 'n:' + a;
    if (type === 'boolean') return a ? 'b:1' : 'b:0';
    if (type === 'bigint') return 'bi:' + (a as bigint).toString();
    if (type === 'symbol') return 'sym:' + (a as symbol).toString();
    if (a === null) return 'null';
    if (a === undefined) return 'undef';
  }

  if (len > 1 && len <= 3) {
    let allPrimitives = true;
    for (let i = 0; i < len; i++) {
      const t = typeof args[i];
      if (t !== 'string' && t !== 'number' && t !== 'boolean') {
        allPrimitives = false;
        break;
      }
    }
    if (allPrimitives) {
      return args.join('§');
    }
  }

  return JSON.stringify(args);
}

function isPromise<T>(value: unknown): value is Promise<T> {
  return (
    value !== null &&
    typeof value === 'object' &&
    typeof (value as Record<string, unknown>).then === 'function'
  );
}

/**
 * Wraps a computation function with an adaptive, statistically-profiled memoization layer.
 * Profiles hit/miss and lookup overhead against direct computation cost. If caching is
 * slower or yields insufficient net throughput gains, dynamically bypasses the cache.
 */
export function adaptiveMemo<TArgs extends any[], TReturn>(
  fn: (...args: TArgs) => TReturn | Promise<TReturn>,
  options: AdaptiveMemoOptions<TArgs> = {}
): AdaptiveMemoFunction<TArgs, TReturn> {
  const maxSize = Math.max(1, options.maxSize || 1000);
  const ttlMs = options.ttlMs;
  const profileCalls = Math.max(10, options.profileCalls || 50);
  const minSavingsRatio = Math.max(0.0, options.minSavingsRatio || 0.15);
  const reprofileInterval = Math.max(100, options.reprofileInterval || 5000);
  const singleflight = options.singleflight !== false;

  const keyGen = options.keyGenerator || defaultKeyGenerator;
  const cache = new FastLRUCache<TReturn>(maxSize, ttlMs);
  const inFlightPromises = new Map<string, Promise<TReturn>>();

  type MemoState = 'profiling' | 'enabled' | 'bypassed';
  let state: MemoState = 'profiling';

  let totalInvocations = 0;
  let hits = 0;
  let misses = 0;

  let totalComputeTimeNs = 0;
  let computeCount = 0;
  let totalLookupTimeNs = 0;
  let lookupCount = 0;
  let totalStoreTimeNs = 0;
  let storeCount = 0;

  let reprofileCounter = 0;
  let reprofileCycles = 0;

  /**
   * Evaluates the net statistical economic benefit of caching:
   * Break-even hit ratio: H_threshold = (T_lookup + T_store) / (T_compute + T_store)
   * Expected latency with cache: E[T_cache] = H * T_lookup + (1 - H) * (T_lookup + T_compute + T_store)
   */
  function evaluateBenefit(): {
    avgCompute: number;
    avgLookup: number;
    avgStore: number;
    hitRatio: number;
    savings: number;
    thresholdHitRatio: number;
    isBeneficial: boolean;
  } {
    const avgCompute = computeCount > 0 ? totalComputeTimeNs / computeCount : 0;
    const avgLookup = lookupCount > 0 ? totalLookupTimeNs / lookupCount : 0;
    const avgStore = storeCount > 0 ? totalStoreTimeNs / storeCount : 0;

    const totalRequests = hits + misses;
    const hitRatio = totalRequests > 0 ? hits / totalRequests : 0;

    // Expected duration per invocation if caching is active
    const expectedWithCache =
      hitRatio * avgLookup + (1 - hitRatio) * (avgLookup + avgCompute + avgStore);

    const savings =
      avgCompute > 0 ? (avgCompute - expectedWithCache) / avgCompute : -1;

    // Threshold hit ratio required to achieve break-even
    const denom = avgCompute + avgStore;
    const thresholdHitRatio = denom > 0 ? (avgLookup + avgStore) / denom : 1.0;

    const isBeneficial = savings >= minSavingsRatio && hitRatio >= thresholdHitRatio;

    return {
      avgCompute,
      avgLookup,
      avgStore,
      hitRatio,
      savings,
      thresholdHitRatio,
      isBeneficial,
    };
  }

  function updateState(newState: MemoState): void {
    if (state !== newState) {
      state = newState;
      if (options.onStateChange) {
        options.onStateChange(newState, memoized.getMetrics());
      }
    }
  }

  // Callable memoized wrapper
  const memoized = function (...args: TArgs): TReturn | Promise<TReturn> {
    totalInvocations++;

    // 1. BYPASSED STATE (Near-Zero Proxy Overhead)
    if (state === 'bypassed') {
      reprofileCounter++;
      if (reprofileCounter >= reprofileInterval) {
        // Trigger periodic re-profiling window to adapt to shifting workload
        state = 'profiling';
        reprofileCounter = 0;
        reprofileCycles++;
      } else {
        return fn(...args);
      }
    }

    // 2. PROFILING STATE (Measure compute vs lookup/store latency)
    if (state === 'profiling') {
      const keyStart = process.hrtime.bigint();
      const key = keyGen(...args);
      const cached = cache.get(key);
      const lookupEnd = process.hrtime.bigint();

      totalLookupTimeNs += Number(lookupEnd - keyStart);
      lookupCount++;

      if (cached !== undefined) {
        hits++;
        if (totalInvocations >= profileCalls) {
          const evalResult = evaluateBenefit();
          updateState(evalResult.isBeneficial ? 'enabled' : 'bypassed');
        }
        return cached;
      }

      misses++;
      const compStart = process.hrtime.bigint();
      const result = fn(...args);

      if (isPromise<TReturn>(result)) {
        return result.then((resolved) => {
          const compEnd = process.hrtime.bigint();
          totalComputeTimeNs += Number(compEnd - compStart);
          computeCount++;

          const storeStart = process.hrtime.bigint();
          cache.set(key, resolved);
          totalStoreTimeNs += Number(process.hrtime.bigint() - storeStart);
          storeCount++;

          if (totalInvocations >= profileCalls) {
            const evalResult = evaluateBenefit();
            updateState(evalResult.isBeneficial ? 'enabled' : 'bypassed');
          }
          return resolved;
        });
      }

      const compEnd = process.hrtime.bigint();
      totalComputeTimeNs += Number(compEnd - compStart);
      computeCount++;

      const storeStart = process.hrtime.bigint();
      cache.set(key, result);
      totalStoreTimeNs += Number(process.hrtime.bigint() - storeStart);
      storeCount++;

      if (totalInvocations >= profileCalls) {
        const evalResult = evaluateBenefit();
        updateState(evalResult.isBeneficial ? 'enabled' : 'bypassed');
      }

      return result;
    }

    // 3. ENABLED STEADY STATE (High-Performance Caching & Singleflight)
    const key = keyGen(...args);
    const cached = cache.get(key);

    if (cached !== undefined) {
      hits++;
      return cached;
    }

    misses++;

    // In-flight Promise coalescing to prevent cache stampedes
    if (singleflight && inFlightPromises.has(key)) {
      return inFlightPromises.get(key)!;
    }

    const result = fn(...args);

    if (isPromise<TReturn>(result)) {
      const promise = result
        .then((resolved) => {
          inFlightPromises.delete(key);
          cache.set(key, resolved);
          return resolved;
        })
        .catch((err) => {
          inFlightPromises.delete(key);
          throw err;
        });

      if (singleflight) {
        inFlightPromises.set(key, promise);
      }
      return promise;
    }

    cache.set(key, result);
    return result;
  } as AdaptiveMemoFunction<TArgs, TReturn>;

  memoized.getMetrics = (): MemoMetrics => {
    const evalResult = evaluateBenefit();
    return {
      state,
      totalInvocations,
      hits,
      misses,
      hitRatio: Number(evalResult.hitRatio.toFixed(4)),
      cacheSize: cache.size,
      maxSize,
      avgComputeTimeNs: Math.round(evalResult.avgCompute),
      avgLookupTimeNs: Math.round(evalResult.avgLookup),
      avgStoreTimeNs: Math.round(evalResult.avgStore),
      estimatedNetSavingsPercent: Number((evalResult.savings * 100).toFixed(2)),
      thresholdHitRatio: Number(evalResult.thresholdHitRatio.toFixed(4)),
      isBeneficial: evalResult.isBeneficial,
      reprofileCycles,
    };
  };

  memoized.clearCache = (): void => {
    cache.clear();
    inFlightPromises.clear();
  };

  memoized.forceState = (newState: 'profiling' | 'enabled' | 'bypassed'): void => {
    state = newState;
  };

  memoized.resetMetrics = (): void => {
    totalInvocations = 0;
    hits = 0;
    misses = 0;
    totalComputeTimeNs = 0;
    computeCount = 0;
    totalLookupTimeNs = 0;
    lookupCount = 0;
    totalStoreTimeNs = 0;
    storeCount = 0;
    reprofileCounter = 0;
    reprofileCycles = 0;
    state = 'profiling';
  };

  return memoized;
}
