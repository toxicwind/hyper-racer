/**
 * HyperRacer - Universal Garbage Collection & Memory Tracking Engine
 * Provides cross-runtime GC execution (Bun, Node.js V8, Heuristic fallback)
 * and sub-allocation memory delta telemetry via process.memoryUsage().
 */

import { GCController, GCType, MemoryDelta, MemorySnapshot } from '../types/index.js';

interface GlobalWithRuntime {
  Bun?: {
    gc?: (sync: boolean) => void;
  };
  gc?: (sync?: boolean) => void;
}

/**
 * Universal Garbage Collector Controller.
 * Transparently manages memory stabilization across Bun, Node.js, and web runtimes.
 */
export class UniversalGCController implements GCController {
  public readonly available: boolean;
  public readonly type: GCType;
  private readonly _gcFn: ((sync?: boolean) => void) | null = null;

  constructor() {
    const globalObj = globalThis as unknown as GlobalWithRuntime;

    // 1. Detect Bun runtime native GC
    if (typeof globalObj.Bun?.gc === 'function') {
      this.available = true;
      this.type = 'bun';
      this._gcFn = (sync: boolean = true) => globalObj.Bun!.gc!(sync);
      return;
    }

    // 2. Detect Node.js / V8 manual GC (exposed via --expose-gc)
    if (typeof globalObj.gc === 'function') {
      this.available = true;
      this.type = 'v8';
      this._gcFn = (sync: boolean = true) => globalObj.gc!(sync);
      return;
    }

    // 3. Fallback: Heuristic GC pressure stabilization
    this.available = false;
    this.type = typeof process !== 'undefined' ? 'heuristic' : 'none';
    this._gcFn = null;
  }

  /**
   * Invokes the runtime garbage collector if supported.
   * If manual GC is unavailable, performs a gentle heuristic generational memory pass.
   * Returns true if native manual GC was executed, false if heuristic fallback was used.
   */
  public run(): boolean {
    if (this._gcFn) {
      try {
        this._gcFn(true);
        return true;
      } catch {
        // Fall through to heuristic if native GC threw unexpectedly
      }
    }

    // Heuristic generational pressure fallback:
    // Allocates short-lived array chunks and promptly drops references,
    // encouraging the VM generational scavenge collector to run.
    this._applyHeuristicPressure();
    return false;
  }

  /**
   * Generates minor allocation churn to encourage generational scavenging
   * without creating long-term retained heap bloat.
   */
  private _applyHeuristicPressure(): void {
    try {
      const CHUNK_SIZE = 1024 * 64; // 64K elements
      for (let i = 0; i < 4; i++) {
        const temp = new Array(CHUNK_SIZE);
        temp[0] = i;
        temp[CHUNK_SIZE - 1] = i;
      }
    } catch {
      // Ignore allocation errors in constrained sandbox environments
    }
  }

  /**
   * Suspends execution, triggers GC, flushes the event loop and microtask queue,
   * and allows background JIT compilation and GC worker threads to reach quiescence.
   */
  public async stabilize(delayMs: number = 10): Promise<void> {
    // 1. Initial GC pass
    this.run();

    // 2. Drain microtasks and let event loop tick
    await new Promise<void>((resolve) => {
      if (typeof setImmediate === 'function') {
        setImmediate(resolve);
      } else {
        setTimeout(resolve, 0);
      }
    });

    // 3. Second GC pass to clean up any finalizer or promise-tick leftovers
    this.run();

    // 4. Hardware and thread quiescence delay
    if (delayMs > 0) {
      await new Promise<void>((resolve) => setTimeout(resolve, delayMs));
    }
  }

  /**
   * Captures the current memory usage snapshot.
   * Compatible with Node.js and Bun process.memoryUsage(), with safe browser fallbacks.
   */
  public getMemoryUsage(): MemorySnapshot {
    const timestamp = Date.now();

    if (typeof process !== 'undefined' && typeof process.memoryUsage === 'function') {
      try {
        const mem = process.memoryUsage();
        return {
          timestamp,
          rss: mem.rss ?? 0,
          heapTotal: mem.heapTotal ?? 0,
          heapUsed: mem.heapUsed ?? 0,
          external: mem.external ?? 0,
          arrayBuffers: mem.arrayBuffers ?? 0,
        };
      } catch {
        // Fallback below
      }
    }

    // Browser performance.memory fallback (Chromium)
    const perf =
      typeof performance !== 'undefined'
        ? (performance as unknown as {
            memory?: {
              usedJSHeapSize?: number;
              totalJSHeapSize?: number;
              jsHeapSizeLimit?: number;
            };
          })
        : undefined;

    if (perf?.memory) {
      const heapUsed = perf.memory.usedJSHeapSize ?? 0;
      const heapTotal = perf.memory.totalJSHeapSize ?? 0;
      return {
        timestamp,
        rss: heapTotal,
        heapTotal,
        heapUsed,
        external: 0,
        arrayBuffers: 0,
      };
    }

    // Default neutral snapshot
    return {
      timestamp,
      rss: 0,
      heapTotal: 0,
      heapUsed: 0,
      external: 0,
      arrayBuffers: 0,
    };
  }

  /**
   * Computes the signed difference in bytes between two memory snapshots.
   */
  public calculateDelta(before: MemorySnapshot, after: MemorySnapshot): MemoryDelta {
    return {
      rss: after.rss - before.rss,
      heapTotal: after.heapTotal - before.heapTotal,
      heapUsed: after.heapUsed - before.heapUsed,
      external: after.external - before.external,
      arrayBuffers: after.arrayBuffers - before.arrayBuffers,
    };
  }
}

/** Default singleton GC controller for the current runtime */
export const defaultGC: GCController = new UniversalGCController();

/**
 * Creates a new instance of the GC controller.
 */
export function createGCController(): GCController {
  return new UniversalGCController();
}

/**
 * Measures the net memory allocation delta of a synchronous or asynchronous operation.
 */
export async function trackMemoryDelta<T>(
  fn: () => T | Promise<T>,
  gc: GCController = defaultGC
): Promise<{ result: T; delta: MemoryDelta; before: MemorySnapshot; after: MemorySnapshot }> {
  await gc.stabilize(5);
  const before = gc.getMemoryUsage();
  const result = await fn();
  const after = gc.getMemoryUsage();
  const delta = gc.calculateDelta(before, after);
  return { result, delta, before, after };
}

/**
 * Formats a byte quantity into a human-readable string with sign and appropriate binary units.
 */
export function formatBytes(bytes: number, precision: number = 2): string {
  if (bytes === 0) return '0 B';

  const sign = bytes > 0 ? '+' : '-';
  const absBytes = Math.abs(bytes);

  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const index = Math.min(Math.floor(Math.log(absBytes) / Math.log(1024)), units.length - 1);
  const value = absBytes / Math.pow(1024, index);

  return `${sign}${value.toFixed(precision)} ${units[index]}`;
}
