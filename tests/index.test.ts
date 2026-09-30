import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HighPrecisionTimer,
  StatisticsEngine,
  EquivalenceChecker,
  InputFuzzer,
  race,
  createAdaptiveRoute,
  TerminalReporter,
  TerminalColors,
  MarkdownReporter,
  JsonReporter,
  RaceSuiteResult,
  CandidateResult,
  StatsReport,
} from '../src/index.js';

test('HighPrecisionTimer: calibration and precision measurements', async () => {
  const timer = new HighPrecisionTimer();
  assert.ok(timer.getOverheadNs() >= 0, 'Timer overhead should be non-negative.');

  const t1 = timer.nowNs();
  let dummy = 0;
  for (let i = 0; i < 10000; i++) {
    dummy += i;
  }
  const elapsed = timer.elapsedNs(t1);

  assert.ok(elapsed > 0, `Elapsed time must be greater than zero, got ${elapsed}`);
  assert.ok(dummy > 0, 'Dummy loop must have executed');

  await timer.forceGC();
});

test('StatisticsEngine: metric accuracy, percentiles, and ops/sec', () => {
  const samples = [100, 105, 95, 110, 90, 102, 98, 103, 97, 100];
  const stats = StatisticsEngine.compute(samples);

  assert.equal(stats.sampleCount, 10);
  assert.equal(stats.minNs, 90);
  assert.equal(stats.maxNs, 110);
  assert.equal(stats.medianNs, 100);
  assert.equal(stats.meanNs, 100);
  assert.ok(stats.stdDevNs > 0, 'Standard deviation should be positive');
  assert.ok(stats.opsPerSec > 0, 'Ops/sec should be positive');

  assert.equal(StatisticsEngine.formatNs(500), '500.00 ns');
  assert.equal(StatisticsEngine.formatNs(1500), '1.50 µs');
  assert.equal(StatisticsEngine.formatNs(2_500_000), '2.50 ms');
  assert.equal(StatisticsEngine.formatNs(3_500_000_000), '3.50 s');
});

test('EquivalenceChecker: deep equality validation across complex data structures', () => {
  assert.ok(EquivalenceChecker.isDeepEqual(42, 42));
  assert.ok(!EquivalenceChecker.isDeepEqual(42, '42'));
  assert.ok(EquivalenceChecker.isDeepEqual(NaN, NaN));

  const objA = { x: 1, y: [2, 3], z: { inner: 'test' } };
  const objB = { x: 1, y: [2, 3], z: { inner: 'test' } };
  const objC = { x: 1, y: [2, 4], z: { inner: 'test' } };

  assert.ok(EquivalenceChecker.isDeepEqual(objA, objB));
  assert.ok(!EquivalenceChecker.isDeepEqual(objA, objC));

  const mapA = new Map([['k1', 'v1'], ['k2', 'v2']]);
  const mapB = new Map([['k1', 'v1'], ['k2', 'v2']]);
  assert.ok(EquivalenceChecker.isDeepEqual(mapA, mapB));

  const setA = new Set([1, 2, 3]);
  const setB = new Set([1, 2, 3]);
  assert.ok(EquivalenceChecker.isDeepEqual(setA, setB));

  const statusPass = EquivalenceChecker.verifyCandidates(
    [10, 20, 30],
    [10, 20, 30],
    ['a', 'b', 'c']
  );
  assert.ok(statusPass.passed);

  const statusFail = EquivalenceChecker.verifyCandidates(
    [10, 20, 30],
    [10, 999, 30],
    ['a', 'b', 'c']
  );
  assert.ok(!statusFail.passed);
  assert.equal(statusFail.discrepancyCount, 1);
});

test('InputFuzzer: generates diverse deterministic test inputs', () => {
  const inputs = InputFuzzer.generateDiverseInputs(35);
  assert.equal(inputs.length, 35);
  assert.ok(inputs.includes(''));
  assert.ok(inputs.some((x: unknown) => typeof x === 'number'));
  assert.ok(inputs.some((x: unknown) => Array.isArray(x)));
  assert.ok(inputs.some((x: unknown) => typeof x === 'object' && x !== null));
});

test('HyperRacer: benchmarking synchronization and candidate ranking', async () => {
  const suite = await race<number, number>(
    'Multiplication vs BitShift',
    {
      'BitShift (n << 1)': (n: number) => n << 1,
      'Multiplication (n * 2)': (n: number) => n * 2,
    },
    {
      warmupIterations: 50,
      minIterations: 100,
      maxTimeMs: 100,
      checkEquivalence: true,
      testInputs: [2, 4, 8, 16, 32, 64],
    }
  );

  assert.equal(suite.title, 'Multiplication vs BitShift');
  assert.equal(suite.candidates.length, 2);
  assert.equal(suite.winner.rank, 1);
  assert.ok(suite.winner.isWinner);
  assert.ok(suite.winner.stats.opsPerSec >= suite.slowest.stats.opsPerSec);
  assert.ok(suite.candidates.every((c: CandidateResult) => c.equivalence.passed));
});

test('AdaptiveRouter: auto-calibrates to fastest candidate and routes calls', async () => {
  const router = createAdaptiveRoute<[number], number>(
    'MathAddRouter',
    {
      'Direct Add': (x: number) => x + 10,
      'Loop Add': (x: number) => {
        let res = x;
        for (let i = 0; i < 10; i++) res += 1;
        return res;
      },
    },
    {
      calibrationInputs: [[5], [10], [15]],
      warmupCount: 50,
      minMeasurementMs: 100,
    }
  );

  assert.equal(router.name, 'MathAddRouter');
  const chosenWinner = await router.calibrate();
  assert.ok(chosenWinner === 'Direct Add' || chosenWinner === 'Loop Add');

  // Verify call accuracy
  const val = router.execute(5);
  assert.equal(val, 15);

  const telemetry = router.getTelemetry();
  assert.equal(telemetry.activeCandidate, chosenWinner);
  assert.equal(telemetry.invocations, 1);

  // Manual override test
  router.forceCandidate('Loop Add');
  assert.equal(router.getActiveCandidateName(), 'Loop Add');
  assert.equal(router.execute(20), 30);
});

const baseStats: StatsReport = {
  iterations: 1000,
  sampleCount: 1000,
  outlierCount: 0,
  totalTimeNs: 1_000_000,
  minNs: 900,
  maxNs: 1200,
  meanNs: 1000,
  medianNs: 1000,
  varianceNs: 25,
  stdDevNs: 5,
  standardErrorNs: 0.16,
  marginOfErrorNs: 0.31,
  relativeMarginOfErrorPct: 0.031,
  marginOfErrorPct: 0.31,
  confidenceInterval95: [999.69, 1000.31],
  p25Ns: 950,
  p50Ns: 1000,
  p75Ns: 1050,
  p90Ns: 1100,
  p95Ns: 1150,
  p99Ns: 1190,
  iqrNs: 100,
  opsPerSec: 1_000_000,
  speedupRelativeFastest: 1,
  speedupRelativeSlowest: 2,
  histogram: [],
};

test('Reporters: Terminal, Markdown, and JSON serialization and diffing', async () => {
  TerminalColors.setEnabled(false);

  const mockSuite: RaceSuiteResult = {
    title: 'Reporter Validation Suite',
    timestamp: '2026-09-29T14:00:00.000Z',
    system: {
      runtime: 'node',
      runtimeVersion: 'v20.0.0',
      os: 'Linux 6.8',
      arch: 'x64',
      cpuModel: 'Intel i9',
      cpuCores: 16,
      memoryTotalBytes: 34359738368,
    },
    winner: {
      name: 'Algorithm Alpha',
      rank: 1,
      stats: baseStats,
      speedup: 2.0,
      slowdown: 1.0,
      isWinner: true,
      isSlowest: false,
      equivalence: { passed: true },
    },
    slowest: {
      name: 'Algorithm Beta',
      rank: 2,
      stats: {
        ...baseStats,
        totalTimeNs: 2_000_000,
        meanNs: 2000,
        varianceNs: 50,
        stdDevNs: 7.07,
        marginOfErrorPct: 0.44,
        minNs: 1800,
        maxNs: 2300,
        medianNs: 2000,
        p75Ns: 2050,
        p90Ns: 2100,
        p95Ns: 2150,
        p99Ns: 2200,
        opsPerSec: 500_000,
      },
      speedup: 1.0,
      slowdown: 2.0,
      isWinner: false,
      isSlowest: true,
      equivalence: { passed: true },
    },
    candidates: [],
  };
  mockSuite.candidates = [mockSuite.winner, mockSuite.slowest];

  // 1. Terminal Reporter
  const termOut = TerminalReporter.render(mockSuite);
  assert.ok(termOut.includes('HYPER-RACER LEADERBOARD'));
  assert.ok(termOut.includes('Algorithm Alpha'));
  assert.ok(termOut.includes('1,000,000 ops/s'));

  // 2. Markdown Reporter
  const mdOut = MarkdownReporter.render(mockSuite);
  assert.ok(mdOut.includes('## 🏎️ Hyper-Racer Benchmark Report'));
  assert.ok(mdOut.includes('| 🥇 1 | **Algorithm Alpha** (winner) |'));
  assert.ok(mdOut.includes('<svg'));

  // 3. JSON Reporter
  const jsonStr = JsonReporter.serialize(mockSuite, true);
  const deserialized = JsonReporter.deserialize(jsonStr);
  assert.equal(deserialized.suite.title, mockSuite.title);

  // 4. CI Regression Engine
  const degradedSuite = JSON.parse(jsonStr).suite as RaceSuiteResult;
  degradedSuite.candidates[0]!.stats.opsPerSec = 700_000; // 30% drop

  const ciComparison = JsonReporter.compareRuns(mockSuite, degradedSuite, {
    maxThroughputDropPct: 10.0,
    maxLatencyIncreasePct: 10.0,
  });

  assert.equal(ciComparison.passed, false, 'Should flag CI regression on 30% throughput drop');
  const ciMd = JsonReporter.generateCIDiffMarkdown(ciComparison);
  assert.ok(ciMd.includes('❌ REGRESSED'));
});
