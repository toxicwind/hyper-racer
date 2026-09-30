import {
  race,
  createAdaptiveRoute,
  TerminalReporter,
  MarkdownReporter,
  JsonReporter,
} from '../src/index.js';

// ============================================================================
// HELPER: Custom Boyer-Moore-Horspool String Search Implementation
// ============================================================================
function boyerMooreHorspoolSearch(text: string, pattern: string): number {
  const n = text.length;
  const m = pattern.length;
  if (m === 0) return 0;
  if (m > n) return -1;

  const badCharTable: number[] = new Array(256).fill(m);
  for (let i = 0; i < m - 1; i++) {
    badCharTable[pattern.charCodeAt(i)! % 256] = m - 1 - i;
  }

  let s = 0;
  while (s <= n - m) {
    let j = m - 1;
    while (j >= 0 && pattern[j] === text[s + j]) {
      j--;
    }
    if (j < 0) {
      return s;
    }
    s += badCharTable[text.charCodeAt(s + m - 1)! % 256]!;
  }
  return -1;
}

async function runShowcase() {
  console.log('\n🚀 STARTING HYPER-RACER BENCHMARK DEMONSTRATION SUITE...\n');

  // ============================================================================
  // RACE 1: String Search Implementations
  // ============================================================================
  const haystack = 'The quick brown fox jumps over the lazy dog and discovers hyper-racer high performance universal benchmarking engine';
  const needle = 'hyper-racer';
  const regexNeedle = /hyper-racer/;

  const stringSearchSuite = await race<string, boolean>(
    'Race 1: Substring Matching Algorithms',
    {
      'RegExp#test': () => regexNeedle.test(haystack),
      'String#includes': () => haystack.includes(needle),
      'String#indexOf': () => haystack.indexOf(needle) !== -1,
      'Boyer-Moore-Horspool': () => boyerMooreHorspoolSearch(haystack, needle) !== -1,
    },
    {
      warmupIterations: 500,
      minIterations: 1000,
      maxTimeMs: 400,
      checkEquivalence: true,
      testInputs: [haystack],
    }
  );

  console.log(TerminalReporter.render(stringSearchSuite));
  console.log('\n');

  // ============================================================================
  // RACE 2: Array Deduplication Strategies
  // ============================================================================
  const sampleArray = [
    12, 5, 8, 12, 44, 5, 99, 12, 33, 8, 105, 44, 2, 8, 99, 1000, 5, 12, 77, 88, 33, 2, 105
  ];

  const arrayDeduplicationSuite = await race<number[], number[]>(
    'Race 2: Array Deduplication Strategies',
    {
      'Set (Array.from)': (arr) => Array.from(new Set(arr)),
      'Set (Spread syntax)': (arr) => [...new Set(arr)],
      'Filter + indexOf': (arr) => arr.filter((item, index) => arr.indexOf(item) === index),
      'Map Key Collection': (arr) => {
        const map = new Map<number, boolean>();
        for (let i = 0; i < arr.length; i++) {
          map.set(arr[i]!, true);
        }
        return Array.from(map.keys());
      },
      'Sorted In-Place Loop': (arr) => {
        if (arr.length <= 1) return [...arr];
        const sorted = [...arr].sort((a, b) => a - b);
        const unique: number[] = [sorted[0]!];
        for (let i = 1; i < sorted.length; i++) {
          if (sorted[i] !== sorted[i - 1]) {
            unique.push(sorted[i]!);
          }
        }
        return unique;
      },
    },
    {
      warmupIterations: 200,
      minIterations: 500,
      maxTimeMs: 400,
      checkEquivalence: true,
      testInputs: [sampleArray],
      comparator: (a: number[], b: number[]) => {
        // Compare set of elements since sort orders may differ
        const setA = new Set(a);
        const setB = new Set(b);
        if (setA.size !== setB.size) return false;
        for (const item of setA) {
          if (!setB.has(item)) return false;
        }
        return true;
      },
    }
  );

  console.log(TerminalReporter.render(arrayDeduplicationSuite));
  console.log('\n');

  // ============================================================================
  // RACE 3: Object Cloning Strategies
  // ============================================================================
  const sourceObject = {
    id: 101,
    name: 'Production Cluster',
    active: true,
    tags: ['aws', 'us-east-1', 'node20'],
    metrics: { cpu: 0.42, memoryMb: 1024, load: [1.2, 0.8, 0.5] },
  };

  const objectCloningSuite = await race<typeof sourceObject, typeof sourceObject>(
    'Race 3: Deep & Shallow Object Cloning',
    {
      'structuredClone': (obj) => structuredClone(obj),
      'JSON.parse + stringify': (obj) => JSON.parse(JSON.stringify(obj)),
      'Shallow Spread': (obj) => ({ ...obj, tags: [...obj.tags], metrics: { ...obj.metrics, load: [...obj.metrics.load] } }),
      'Manual Recursive Copy': (obj) => {
        return {
          id: obj.id,
          name: obj.name,
          active: obj.active,
          tags: [obj.tags[0]!, obj.tags[1]!, obj.tags[2]!],
          metrics: {
            cpu: obj.metrics.cpu,
            memoryMb: obj.metrics.memoryMb,
            load: [obj.metrics.load[0]!, obj.metrics.load[1]!, obj.metrics.load[2]!],
          },
        };
      },
    },
    {
      warmupIterations: 300,
      minIterations: 500,
      maxTimeMs: 400,
      checkEquivalence: true,
      testInputs: [sourceObject],
    }
  );

  console.log(TerminalReporter.render(objectCloningSuite));
  console.log('\n');

  // ============================================================================
  // RACE 4: Adaptive Route in Action
  // ============================================================================
  console.log('╭────────────────────────────────────────────────────────────────────────────────────╮');
  console.log('│ 🔄 ADAPTIVE ROUTER: DYNAMIC RUNTIME SELECTION & ROUTING                              │');
  console.log('╰────────────────────────────────────────────────────────────────────────────────────╯');

  interface FibArgs {
    n: number;
  }

  const fibRouter = createAdaptiveRoute<[FibArgs], number>(
    'FibonacciOptimizer',
    {
      'Naive Recursive': ({ n }) => {
        const fib = (num: number): number => (num <= 1 ? num : fib(num - 1) + fib(num - 2));
        return fib(n);
      },
      'Iterative Loop': ({ n }) => {
        if (n <= 1) return n;
        let a = 0;
        let b = 1;
        for (let i = 2; i <= n; i++) {
          const c = a + b;
          a = b;
          b = c;
        }
        return b;
      },
      'Binet Formula Closed Form': ({ n }) => {
        const sqrt5 = Math.sqrt(5);
        const phi = (1 + sqrt5) / 2;
        return Math.round(Math.pow(phi, n) / sqrt5);
      },
      'Dynamic Programming Cache': ({ n }) => {
        const table = new Uint32Array(n + 2);
        table[0] = 0;
        table[1] = 1;
        for (let i = 2; i <= n; i++) {
          table[i] = table[i - 1]! + table[i - 2]!;
        }
        return table[n]!;
      },
    },
    {
      calibrationInputs: [[{ n: 24 }]],
      warmupCount: 200,
      minMeasurementMs: 300,
    }
  );

  console.log(`Initial Fallback Active Candidate: "${fibRouter.getActiveCandidateName()}"`);
  console.log('Running automatic calibration race...');
  const winner = await fibRouter.calibrate();
  console.log(`✅ Calibration Completed! Auto-selected optimal candidate: "${winner}"`);

  // Run 100,000 production calls through the adaptive router
  const sampleCalls = 100_000;
  for (let i = 0; i < sampleCalls; i++) {
    fibRouter.execute({ n: 20 });
  }

  const telemetry = fibRouter.getTelemetry();
  console.log('\nTelemetry Report:');
  console.log(` - Active Implementation : ${telemetry.activeCandidate}`);
  console.log(` - Total Invocations    : ${telemetry.invocations.toLocaleString()}`);
  console.log(` - Calibrated Timestamp : ${telemetry.calibratedAt}`);
  console.log(' - Candidate Rankings:');
  for (const r of telemetry.candidateRankings) {
    console.log(`    * ${r.name.padEnd(28)} | ${r.speedup.toFixed(2)}x speedup | ${r.opsPerSec.toLocaleString()} ops/s`);
  }

  // ============================================================================
  // EXPORTER SAMPLES (Markdown & JSON)
  // ============================================================================
  console.log('\n📄 GENERATING EXPORT ARTIFACTS...');
  const markdownOutput = MarkdownReporter.render(stringSearchSuite);
  console.log('\n[Markdown Preview (First 400 chars)]:\n' + markdownOutput.slice(0, 400) + '...\n');

  const jsonSerialized = JsonReporter.serialize(stringSearchSuite, true);
  console.log('[JSON Output Size]:', jsonSerialized.length, 'bytes');

  // Demonstrate CI regression diff
  const simulatedDegradedSuite = JSON.parse(jsonSerialized).suite;
  simulatedDegradedSuite.candidates[0].stats.opsPerSec = Math.round(
    simulatedDegradedSuite.candidates[0].stats.opsPerSec * 0.85
  );

  const ciComparison = JsonReporter.compareRuns(stringSearchSuite, simulatedDegradedSuite);
  console.log('\n[CI Regression Guard Test Result]:');
  console.log(JsonReporter.generateCIDiffMarkdown(ciComparison));

  console.log('\n🎉 ALL HYPER-RACER DEMONSTRATIONS COMPLETED SUCCESSFULLY.\n');
}

runShowcase().catch(err => {
  console.error('Showcase encountered an error:', err);
  process.exit(1);
});
