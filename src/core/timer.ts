/**
 * HyperRacer - High-Resolution Monotonic Timer Abstraction
 * Detects Bun.nanoseconds(), process.hrtime.bigint(), or performance.now()
 */

import { TimerProvider, TimerType } from '../types/index.js';

/**
 * High-precision timer using Bun's native C++ monotonic clock.
 * Bun.nanoseconds() returns sub-nanosecond floating-point precision.
 */
export class BunTimer implements TimerProvider {
  public readonly name = 'Bun.nanoseconds()';
  public readonly type: TimerType = 'bun';
  public readonly resolutionNs = 0.5;

  public now(): number {
    return (globalThis as unknown as { Bun: { nanoseconds: () => number } }).Bun.nanoseconds();
  }

  public diff(start: bigint | number, end: bigint | number): number {
    return Number(end) - Number(start);
  }
}

/**
 * Ultra-high-resolution monotonic timer using Node.js process.hrtime.bigint().
 * Returns integer nanoseconds as a BigInt.
 */
export class NodeHrtimeTimer implements TimerProvider {
  public readonly name = 'process.hrtime.bigint()';
  public readonly type: TimerType = 'hrtime';
  public readonly resolutionNs = 1.0;

  public now(): bigint {
    return process.hrtime.bigint();
  }

  public diff(start: bigint | number, end: bigint | number): number {
    if (typeof start === 'bigint' && typeof end === 'bigint') {
      return Number(end - start);
    }
    return Number(end) - Number(start);
  }
}

/**
 * Monotonic fallback timer using standard W3C High Resolution Time (performance.now()).
 * Converts fractional milliseconds to nanoseconds.
 */
export class PerformanceTimer implements TimerProvider {
  public readonly name = 'performance.now()';
  public readonly type: TimerType = 'performance';
  public readonly resolutionNs = 100.0;

  public now(): number {
    return performance.now() * 1_000_000;
  }

  public diff(start: bigint | number, end: bigint | number): number {
    return Number(end) - Number(start);
  }
}

/**
 * Detects the runtime environment and returns the optimal TimerProvider.
 * Priority:
 * 1. Bun.nanoseconds() (Bun runtime)
 * 2. process.hrtime.bigint() (Node.js runtime)
 * 3. performance.now() (Browser / Cloudflare Workers / Deno / Edge)
 */
export function detectTimer(): TimerProvider {
  const globalObj = globalThis as unknown as {
    Bun?: { nanoseconds?: unknown };
  };

  // 1. Check Bun.nanoseconds()
  if (typeof globalObj.Bun?.nanoseconds === 'function') {
    return new BunTimer();
  }

  // 2. Check Node.js process.hrtime.bigint()
  if (
    typeof process !== 'undefined' &&
    typeof process.hrtime === 'function' &&
    typeof process.hrtime.bigint === 'function'
  ) {
    return new NodeHrtimeTimer();
  }

  // 3. Fallback to performance.now()
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return new PerformanceTimer();
  }

  throw new Error('HyperRacer: No compatible monotonic high-resolution timer found in host environment.');
}

/**
 * Instantiates a specific timer provider or automatically resolves the best available one.
 */
export function createTimer(preferredType?: TimerType): TimerProvider {
  if (!preferredType) {
    return detectTimer();
  }

  switch (preferredType) {
    case 'bun': {
      const globalObj = globalThis as unknown as { Bun?: { nanoseconds?: unknown } };
      if (typeof globalObj.Bun?.nanoseconds === 'function') {
        return new BunTimer();
      }
      throw new Error("HyperRacer: Requested 'bun' timer, but Bun.nanoseconds() is not available.");
    }
    case 'hrtime': {
      if (typeof process !== 'undefined' && typeof process.hrtime?.bigint === 'function') {
        return new NodeHrtimeTimer();
      }
      throw new Error("HyperRacer: Requested 'hrtime' timer, but process.hrtime.bigint() is not available.");
    }
    case 'performance': {
      if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
        return new PerformanceTimer();
      }
      throw new Error("HyperRacer: Requested 'performance' timer, but performance.now() is not available.");
    }
    default:
      return detectTimer();
  }
}

/** Default singleton timer provider for the current runtime */
export const defaultTimer: TimerProvider = detectTimer();

/**
 * Returns current monotonic time in nanoseconds as a number.
 */
export function getMonotonicNs(timer: TimerProvider = defaultTimer): number {
  const ts = timer.now();
  return typeof ts === 'bigint' ? Number(ts) : ts;
}

/**
 * Measures the execution time of a synchronous function in nanoseconds.
 */
export function measureSync<T>(
  fn: () => T,
  timer: TimerProvider = defaultTimer
): { result: T; durationNs: number } {
  const start = timer.now();
  const result = fn();
  const end = timer.now();
  const durationNs = timer.diff(start, end);
  return { result, durationNs };
}

/**
 * Measures the execution time of an asynchronous function in nanoseconds.
 */
export async function measureAsync<T>(
  fn: () => Promise<T>,
  timer: TimerProvider = defaultTimer
): Promise<{ result: T; durationNs: number }> {
  const start = timer.now();
  const result = await fn();
  const end = timer.now();
  const durationNs = timer.diff(start, end);
  return { result, durationNs };
}

/**
 * Scales a nanosecond duration to human-friendly units.
 */
export function scaleDuration(
  ns: number,
  forcedUnit: 'auto' | 'ns' | 'us' | 'ms' | 's' = 'auto',
  precision: number = 2
): { value: number; unit: string; formatted: string } {
  if (forcedUnit !== 'auto') {
    let val: number;
    switch (forcedUnit) {
      case 'ns':
        val = ns;
        break;
      case 'us':
        val = ns / 1_000;
        break;
      case 'ms':
        val = ns / 1_000_000;
        break;
      case 's':
        val = ns / 1_000_000_000;
        break;
    }
    return {
      value: val,
      unit: forcedUnit === 'us' ? 'µs' : forcedUnit,
      formatted: `${val.toFixed(precision)} ${forcedUnit === 'us' ? 'µs' : forcedUnit}`,
    };
  }

  const absNs = Math.abs(ns);
  if (absNs < 1_000) {
    return {
      value: ns,
      unit: 'ns',
      formatted: `${ns.toFixed(precision)} ns`,
    };
  } else if (absNs < 1_000_000) {
    const val = ns / 1_000;
    return {
      value: val,
      unit: 'µs',
      formatted: `${val.toFixed(precision)} µs`,
    };
  } else if (absNs < 1_000_000_000) {
    const val = ns / 1_000_000;
    return {
      value: val,
      unit: 'ms',
      formatted: `${val.toFixed(precision)} ms`,
    };
  } else {
    const val = ns / 1_000_000_000;
    return {
      value: val,
      unit: 's',
      formatted: `${val.toFixed(precision)} s`,
    };
  }
}

/**
 * Format a duration in nanoseconds into a formatted string.
 */
export function formatDuration(ns: number, precision: number = 2): string {
  return scaleDuration(ns, 'auto', precision).formatted;
}

export function nsToUs(ns: number): number {
  return ns / 1_000;
}

export function nsToMs(ns: number): number {
  return ns / 1_000_000;
}

export function nsToSec(ns: number): number {
  return ns / 1_000_000_000;
}

/**
 * HighPrecisionTimer — legacy-compatible facade over process.hrtime.bigint().
 * Kept as the timing primitive for HyperRacer: monotonic nanosecond clock,
 * calibrated call overhead, and cooperative GC between measurement phases.
 */
export class HighPrecisionTimer {
  static isBun: boolean = typeof (globalThis as unknown as { Bun?: unknown }).Bun !== 'undefined';
  overheadNs = 0;

  constructor() {
    this.overheadNs = this.calibrateOverhead();
  }

  nowNs(): bigint {
    return process.hrtime.bigint();
  }

  nowMs(): number {
    return performance.now();
  }

  elapsedNs(startNs: bigint): number {
    const raw = Number(process.hrtime.bigint() - startNs);
    return Math.max(0, raw - this.overheadNs);
  }

  getOverheadNs(): number {
    return this.overheadNs;
  }

  calibrateOverhead(): number {
    const rounds = 1000;
    let total = 0n;
    for (let i = 0; i < rounds; i++) {
      const t1 = process.hrtime.bigint();
      const t2 = process.hrtime.bigint();
      total += t2 - t1;
    }
    return Math.floor(Number(total / BigInt(rounds)));
  }

  async forceGC(): Promise<void> {
    const g = globalThis as unknown as { gc?: () => void; Bun?: { gc?: (full: boolean) => void } };
    if (typeof g.gc === 'function') {
      g.gc();
    } else if (HighPrecisionTimer.isBun && typeof g.Bun?.gc === 'function') {
      g.Bun.gc(true);
    }
    await new Promise(resolve => setTimeout(resolve, 5));
  }
}
