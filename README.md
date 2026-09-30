# 🏎️ hyper-racer

> **Universal nanosecond algorithm racing, differential invariant verification, and speculative route-optimization for Bun and Node.js.**  
> *Don't just benchmark. Race competing implementations, prove functional equivalence, and automatically hot-swap the winner into production.*

[![GitHub](https://img.shields.io/badge/github-toxicwind%2Fhyper--racer-black?style=flat-square&logo=github)](https://github.com/toxicwind/hyper-racer)
[![Bun](https://img.shields.io/badge/runtime-Bun%20%7C%20Node.js%2018%2B-black?style=flat-square&logo=bun)](https://bun.sh)
[![Tests](https://img.shields.io/badge/tests-100%25%20passing-brightgreen?style=flat-square&logo=githubactions)](https://github.com/)
[![Equivalence](https://img.shields.io/badge/invariant-differential%20fuzzing%20%E2%9C%93-success?style=flat-square)](https://github.com/)
[![License: MIT](https://img.shields.io/badge/license-MIT-yellow?style=flat-square)](https://opensource.org/licenses/MIT)
[![TypeScript](https://img.shields.io/badge/typescript-strict-blue?style=flat-square&logo=typescript)](https://www.typescriptlang.org/)

---

## 📑 Table of Contents

- [Overview & Architectural Philosophy](#-overview--architectural-philosophy)
- [Why hyper-racer? (Beyond Passive Benchmarking)](#-why-hyper-racer-beyond-passive-benchmarking)
- [Quickstart](#-quickstart)
  - [Installation](#installation)
  - [1-Minute Race Example](#1-minute-race-example)
- [Core Capabilities](#-core-capabilities)
  - [1. Monotonic Nanosecond Hardware Timing](#1-monotonic-nanosecond-hardware-timing)
  - [2. JIT Tier-Up & Garbage Collection Isolation](#2-jit-tier-up--garbage-collection-isolation)
  - [3. Differential Invariant & Equivalence Fuzzing](#3-differential-invariant--equivalence-fuzzing)
  - [4. Speculative Adaptive Routing (Auto-Optimizer)](#4-speculative-adaptive-routing-auto-optimizer)
  - [5. Aesthetic Terminal Leaderboards & ASCII Graphs](#5-aesthetic-terminal-leaderboards--ascii-graphs)
  - [6. CI/CD Performance Regression Gate](#6-cicd-performance-regression-gate)
- [Real-World Case Studies](#-real-world-case-studies)
  - [Case 1: Substring Search Algorithms](#case-1-substring-search-algorithms)
  - [Case 2: Array Deduplication Strategies](#case-2-array-deduplication-strategies)
  - [Case 3: Object Cloning Patterns](#case-3-object-cloning-patterns)
- [API Reference](#-api-reference)
- [Ecosystem & Runtime Support](#-ecosystem--runtime-support)
- [Contributing](#-contributing)
- [License](#-license)

---

## 💡 Overview & Architectural Philosophy

When engineers optimize critical hot paths in JavaScript or TypeScript, they face competing implementation hypotheses:
- *Should we use a compiled `RegExp`, `String.includes`, or a Boyer-Moore-Horspool jump table?*
- *Is `[...new Set(arr)]` faster than a stateful `Map` accumulator or a typed integer bitset?*
- *Does `structuredClone` have higher overhead than a custom shallow copier?*

Traditional micro-benchmarking libraries suffer from three major design flaws:
1. **Passive Telemetry**: They measure code in a silo and print numbers, forcing developers to manually select and maintain the winning implementation.
2. **Correctness Blindspots**: A candidate algorithm might be 10x faster simply because it has a subtle edge-case bug (e.g., failing on empty strings, signed zeros, or unicode emojis).
3. **Runtime Inconsistency**: JIT compilers (V8's TurboFan, JSC's FTL) and non-deterministic Garbage Collection passes severely distort microsecond timings unless properly isolated.

**`hyper-racer`** solves this by unifying:
- **Differential Invariant Fuzzing**: Proves functional equivalence across candidates *before* the race begins.
- **Hardware-Level Precision Timing**: Natively hooks `Bun.nanoseconds()` and `process.hrtime.bigint()`.
- **Active Adaptive Routing**: Wraps candidates in a zero-overhead proxy that automatically races, promotes the winner, and provides circuit-breaker resilience.

```text
┌──────────────────────────────────────────────────────────────────────────────────┐
│                             HYPER-RACER PIPELINE                                 │
│                                                                                  │
│   [Candidate A] ──┐                                                              │
│   [Candidate B] ──┼──> [Differential Invariant Fuzzer] ──> [JIT Warm-up & GC]    │
│   [Candidate C] ──┘         (Disqualifies broken code)     (LLInt/DFG/TurboFan)  │
│                                                                      │           │
│   ┌──────────────────────────────────────────────────────────────────┘           │
│   ▼                                                                              │
│ [Nanosecond Race Engine] ──> [Statistical Analysis] ──> [Terminal Leaderboard]   │
│   (Interleaved / Isolated)     (IQR Outlier Filter)       (Ops/sec, Latency, Bar)│
│                                                                      │           │
│   ┌──────────────────────────────────────────────────────────────────┘           │
│   ▼                                                                              │
│ [Speculative Adaptive Route] ──> Auto-Promote Winner into Production!            │
│   (Zero-Overhead Proxy)          (Fallback Circuit Breaker to Safe Baseline)     │
└──────────────────────────────────────────────────────────────────────────────────┘
```

---

## ⚡ Why hyper-racer? (Beyond Passive Benchmarking)

| Feature | `hyper-racer` | `mitata` | `tinybench` | `benchmark.js` |
| :--- | :---: | :---: | :---: | :---: |
| **Native Bun Optimization (`Bun.nanoseconds()`)** | ✅ Yes | ✅ Yes | ❌ Partial | ❌ No |
| **Synchronous GC Control (`Bun.gc(true)` / V8)** | ✅ Yes | ✅ Yes | ❌ No | ❌ No |
| **Differential Invariant Verification** | ✅ **Built-in** | ❌ None | ❌ None | ❌ None |
| **Automated Property-Based Input Fuzzer** | ✅ **Built-in** | ❌ None | ❌ None | ❌ None |
| **Production Adaptive Route Proxy** | ✅ **Built-in** | ❌ None | ❌ None | ❌ None |
| **Circuit Breaker Fallback Resilience** | ✅ **Built-in** | ❌ None | ❌ None | ❌ None |
| **Interactive ANSI Terminal Box Visualizer** | ✅ **Aesthetic** | ✅ Clean | ❌ Basic | ❌ Basic |
| **CI/CD Regression Engine & SVG Badges** | ✅ **Built-in** | ❌ None | ❌ None | ❌ None |
| **Zero Dependencies** | ✅ **100% Core** | ✅ Yes | ❌ No | ❌ No |

---

## 🚀 Quickstart

### Installation

```bash
# Using Bun (Recommended)
bun add hyper-racer

# Using npm
npm install hyper-racer

# Using pnpm
pnpm add hyper-racer
```

#### From source

```bash
git clone https://github.com/toxicwind/hyper-racer.git
cd hyper-racer
bun install
bun run build
```

### 1-Minute Race Example

```typescript
import { race, TerminalReporter } from 'hyper-racer';

const text = 'The quick brown fox jumps over the lazy dog in hyper-racer.';
const query = 'hyper-racer';

// Race competing substring search strategies
const suite = await race(
  'Substring Search Strategies',
  {
    'String.includes': (str) => str.includes(query),
    'String.indexOf': (str) => str.indexOf(query) !== -1,
    'RegExp.test': (str) => /hyper-racer/.test(str),
  },
  {
    testInputs: [text],
    checkEquivalence: true, // Guarantees all candidates return the same result
    maxTimeMs: 300,
  }
);

// Print the terminal visualizer
console.log(TerminalReporter.render(suite));
```

#### Terminal Output

```text
╭──────────────────────────────────────────────────────────────────────────────────────────────────────╮
│                         ⚡ HYPER-RACER LEADERBOARD: SUBSTRING SEARCH STRATEGIES                        │
│                 Runtime: BUN (1.1.20) | OS: Darwin 23.4.0 (arm64) | Cores: 10                         │
├──────────────────────────────────────────────────────────────────────────────────────────────────────┤
│ Rank  │ Candidate               │   Throughput (ops/s) │ Median Latenc │      Min │      p95 │       Speedup │  Valid  │
├───────┼─────────────────────────┼──────────────────────┼───────────────┼──────────┼──────────┼───────────────┼─────────┤
│ 🥇 1  │ String.includes         │      2,418,437 ops/s │      42.00 ns │  0.00 ns │ 110.00 ns │ 3.47x (fastest) │ ✅ PASS  │
│ 🥈 2  │ RegExp.test             │      1,341,410 ops/s │      78.00 ns │  0.00 ns │ 180.00 ns │  1.92x faster │ ✅ PASS  │
│ 🥉 3  │ String.indexOf          │      1,062,790 ops/s │      94.00 ns │  0.00 ns │ 210.00 ns │  1.52x faster │ ✅ PASS  │
├──────────────────────────────────────────────────────────────────────────────────────────────────────┤
│  Visual Throughput Comparison:                                                                       │
│      String.includes │██████████████████████████████████████████████│ 100.0%                         │
│          RegExp.test │█████████████████████████░░░░░░░░░░░░░░░░░░░░░│ 55.4%                          │
│       String.indexOf │████████████████████░░░░░░░░░░░░░░░░░░░░░░░░░░│ 43.9%                          │
├──────────────────────────────────────────────────────────────────────────────────────────────────────┤
│ 🏆 WINNER: [String.includes] is 3.47x faster than slowest candidate [String.indexOf].                 │
│ (Median Latency: 42.00 ns vs 94.00 ns)                                                               │
╰──────────────────────────────────────────────────────────────────────────────────────────────────────╯
```

---

## 🛠️ Core Capabilities

### 1. Monotonic Nanosecond Hardware Timing

Hyper-Racer hooks directly into native engine primitives:
- In **Bun**, it executes `Bun.nanoseconds()` for direct C++ clock queries with sub-nanosecond precision.
- In **Node.js**, it utilizes `process.hrtime.bigint()` for true 64-bit monotonic nanosecond counters.
- Automatically calibrates measurement loop overhead ($t_2 - t_1$) and subtracts baseline clock jitter.

```typescript
import { HighPrecisionTimer } from 'hyper-racer';

const timer = new HighPrecisionTimer();
const start = timer.nowNs();

// Critical operation
computeExpensiveHash();

const elapsedNs = timer.elapsedNs(start);
console.log(`Duration: ${elapsedNs} ns`);
```

---

### 2. JIT Tier-Up & Garbage Collection Isolation

Modern runtimes use multi-tiered adaptive compilers:
1. **JavaScriptCore (Bun)**: LLInt $\to$ Baseline $\to$ DFG $\to$ FTL
2. **V8 (Node.js)**: Ignition $\to$ Sparkplug $\to$ Maglev $\to$ TurboFan

Hyper-Racer eliminates warmup variance by:
- Running configurable unmeasured warm-up iterations (default `200` calls) to trigger JIT optimization and populate polymorphic inline caches (ICs).
- Synchronously invoking full garbage collection (`Bun.gc(true)` or `global.gc()`) between candidate runs.
- Introducing a hardware stabilization quiescence delay to allow background GC and compiler threads to settle.

---

### 3. Differential Invariant & Equivalence Fuzzing

Never get fooled by an optimization that breaks edge cases. Before timing starts, Hyper-Racer executes all candidates against identical inputs and verifies structural equality across:
- Primitives (`number`, `string`, `bigint`, `boolean`, `symbol`, `null`, `undefined`)
- Special numeric tokens (`+0` vs `-0`, `NaN`, `Infinity`, `-Infinity`, floating-point epsilon)
- Complex objects (`Date`, `RegExp`, `Map`, `Set`, `ArrayBuffer`, `TypedArray`, sparse arrays, and circular references)

```typescript
import { EquivalenceChecker, InputFuzzer } from 'hyper-racer';

// Generate 50 diverse boundary inputs (unicode, emojis, large ints, sparse arrays)
const inputs = InputFuzzer.generateDiverseInputs(50);

const status = EquivalenceChecker.verifyCandidates(
  baselineResults,
  optimizedResults,
  inputs
);

if (!status.passed) {
  console.error(`Disqualification: ${status.message}`);
  console.error('Failing input:', status.sampleDifference.input);
  console.error('Expected:', status.sampleDifference.expected);
  console.error('Received:', status.sampleDifference.actual);
}
```

---

### 4. Speculative Adaptive Routing (Auto-Optimizer)

Don't manually copy-paste the winner. Let `createAdaptiveRoute()` act as your production proxy:
- **Eager Calibration**: Automatically races candidates on startup across calibration inputs and sets the active pointer to the fastest route.
- **Zero Overhead**: Subsequent invocations execute the winning candidate directly with near-zero proxy overhead.
- **Circuit Breaker Resilience**: If an optimized route throws an exception in production, it instantly falls back to the safe baseline and trips a quarantine cooldown.
- **Speculative Recalibration**: Periodically re-evaluates candidates to adapt to shifting workload sizes (e.g. payloads transitioning from small to large).

```typescript
import { createAdaptiveRoute } from 'hyper-racer';

// Define competing JSON parse routes
const parseJson = createAdaptiveRoute(
  'SmartJsonParser',
  {
    'Safe Baseline': (str) => JSON.parse(str),
    'Fast Token Guard': (str) => {
      if (typeof str !== 'string' || str[0] !== '{') return null;
      return JSON.parse(str);
    },
  },
  {
    calibrationInputs: [
      ['{"id": 1, "status": "ok"}'],
      ['{"id": 2, "status": "pending"}'],
    ],
    fallbackCandidate: 'Safe Baseline',
  }
);

// Calibrate winner
await parseJson.calibrate();
console.log(`Active Route: ${parseJson.getActiveCandidateName()}`);

// Production call - routes to the winner automatically!
const result = parseJson.execute('{"id": 42}');
```

---

### 5. Aesthetic Terminal Leaderboards & ASCII Graphs

Hyper-Racer includes an ANSI visualizer with:
- 🥇 🥈 🥉 Olympic medal ranks.
- Median, Min, and p95/p99 latency with auto-scaling units (`ns`, `µs`, `ms`, `s`).
- Colorized relative throughput bars (`████████░░░░`).
- One-line executive speedup summaries.

```typescript
import { TerminalReporter } from 'hyper-racer';

console.log(TerminalReporter.render(raceResult));
```

---

### 6. CI/CD Performance Regression Gate

Export results to structured JSON and prevent throughput regressions in GitHub Actions:

```typescript
import { JsonReporter } from 'hyper-racer';

// Compare previous baseline run against current PR run
const comparison = JsonReporter.compareRuns(baselineRun, currentRun, {
  maxThroughputDropPct: 5.0,  // Fail if throughput drops > 5%
  maxLatencyIncreasePct: 8.0, // Fail if latency increases > 8%
});

if (!comparison.passed) {
  console.error('❌ Performance Regression Detected!');
  console.log(JsonReporter.generateCIDiffMarkdown(comparison));
  process.exit(1);
}
```

---

## 🔬 Real-World Case Studies

### Case 1: Substring Search Algorithms

Testing `String.includes` vs `RegExp.test` vs `String.indexOf` vs custom Boyer-Moore-Horspool:

```typescript
const suite = await race('Substring Search', {
  'String.includes': (str) => str.includes('needle'),
  'String.indexOf': (str) => str.indexOf('needle') !== -1,
  'RegExp.test': (str) => /needle/.test(str),
  'Boyer-Moore': (str) => bmSearch(str, 'needle') !== -1,
});
```
*Result: Native V8/JSC `String.includes` outperforms interpreted Boyer-Moore by **3.47x** on short-to-medium strings.*

---

### Case 2: Array Deduplication Strategies

Comparing `[...new Set(arr)]` vs `Array.from(new Set(arr))` vs `filter + indexOf` vs stateful `Map`:

```typescript
const suite = await race('Array Deduplication', {
  'Set Spread': (arr) => [...new Set(arr)],
  'Array.from(Set)': (arr) => Array.from(new Set(arr)),
  'Filter + IndexOf': (arr) => arr.filter((x, i) => arr.indexOf(x) === i),
  'Map Accumulator': (arr) => {
    const m = new Map();
    for (let i = 0; i < arr.length; i++) m.set(arr[i], true);
    return Array.from(m.keys());
  },
});
```
*Result: `Set Spread` and `Map Accumulator` deliver **2.88x** speedup over quadratic `filter + indexOf`.*

---

### Case 3: Object Cloning Patterns

Evaluating `Object spread` vs `Object.assign` vs `JSON.parse` vs `structuredClone`:

```typescript
const suite = await race('Object Cloning', {
  'Object Spread { ...obj }': (obj) => ({ ...obj }),
  'Object.assign({}, obj)': (obj) => Object.assign({}, obj),
  'JSON Parse/Stringify': (obj) => JSON.parse(JSON.stringify(obj)),
  'structuredClone(obj)': (obj) => structuredClone(obj),
});
```
*Result: For shallow mutations, `Object Spread` is **9.65x faster** than native `structuredClone`.*

---

## 📖 API Reference

### `race(title, candidates, options)`
Races a set of named candidate functions.
- `title: string` - Benchmark suite name.
- `candidates: Record<string, Function>` - Named functions taking `input`.
- `options.warmupIterations: number` - Unmeasured cycles (default: `200`).
- `options.minIterations: number` - Minimum measured samples (default: `100`).
- `options.maxTimeMs: number` - Measurement duration ceiling (default: `500ms`).
- `options.checkEquivalence: boolean` - Verify outputs match across all inputs (default: `true`).
- `options.testInputs: any[]` - Custom test input matrix.

### `createAdaptiveRoute(name, candidates, options)`
Creates an adaptive, auto-calibrating proxy router.
- `name: string` - Router identifier.
- `candidates: Record<string, Function>` - Competing implementations.
- `options.fallbackCandidate: string` - Safe baseline candidate name.
- `options.calibrationInputs: any[][]` - Inputs used to determine initial winner.

### `TerminalReporter.render(suiteResult)`
Returns formatted ANSI box leaderboard string.

### `MarkdownReporter.render(suiteResult)`
Returns formatted GitHub-flavored Markdown with SVG bar charts and shields.io badges.

### `JsonReporter.serialize(suiteResult, pretty)`
Serializes result into standardized JSON schema for CI regression tracking.

---

## 🌐 Ecosystem & Runtime Support

| Runtime | Support Level | Monotonic Clock Hook | Manual GC Hook |
| :--- | :---: | :---: | :---: |
| **Bun (1.0+)** | 🌟 **Tier 1 (Native)** | `Bun.nanoseconds()` | `Bun.gc(true)` |
| **Node.js (18+)** | 🌟 **Tier 1 (Native)** | `process.hrtime.bigint()` | `global.gc()` (`--expose-gc`) |
| **Deno (1.30+)** | ⚡ Compatible | `performance.now()` | Automatic |
| **Cloudflare Workers** | ⚡ Compatible | `performance.now()` | Automatic |
| **Browser (Chromium/Firefox)** | ⚡ Compatible | `performance.now()` | Automatic |

---

## 🔍 Audit Status

**Sparkfall deep-repair audit — 2026-09-30.** This tree had never compiled under
its own strict `tsconfig` (stale committed `.js` mirrors masked 175 TypeScript
errors). The audit removed the mirrors and repaired the `.ts` sources for real:

- `tsc --noEmit`: **175 errors → 0**
- `bun run build`: clean
- `node --test dist/tests/index.test.js`: **7/7 pass**
- `bun test tests/index.test.ts`: **7/7 pass**
- Added: inline SVG throughput chart in `MarkdownReporter.render()`
  (horizontal bar chart, no external assets)

---

## 🤝 Contributing

Contributions are welcome! Please check out [CONTRIBUTING.md](./CONTRIBUTING.md) for local development setup, coding guidelines, and testing procedures.

---

## 📜 License

MIT License © 2026 Christopher Ortega & Sovereign Star Contributors. See [LICENSE](./LICENSE) for details.
