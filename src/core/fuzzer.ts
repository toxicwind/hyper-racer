/**
 * InputFuzzer — deterministic diverse test-input generator for candidate races.
 * Produces a fixed corpus of edge-case primitives (empty strings, unicode,
 * NaN, nested structures) then pads deterministically to the requested count.
 */

export class InputFuzzer {
  static generateDiverseInputs(count = 20): unknown[] {
    const primitives: unknown[] = [
      '',
      'a',
      'hello world',
      'The quick brown fox jumps over the lazy dog',
      '🚀 hyper-racer 🔥 Unicode string with accents éàçöñ',
      0,
      1,
      -1,
      42,
      999999,
      Number.MAX_SAFE_INTEGER,
      3.1415926535,
      NaN,
      true,
      false,
      null,
      undefined,
      [],
      [1, 2, 3],
      ['apple', 'banana', 'cherry', 'apple', 'date'],
      [true, false, null, undefined, 42, 'mix'],
      {},
      { id: 1, name: 'primary' },
      { active: true, scores: [100, 95, 88], meta: { tags: ['perf', 'race'] } },
    ];

    const results: unknown[] = [...primitives];
    while (results.length < count) {
      const idx = results.length;
      results.push({
        iteration: idx,
        hash: `fuzz_${(idx * 2654435761).toString(16)}`,
        data: Array.from({ length: (idx % 10) + 1 }, (_, i) => i * 2),
      });
    }

    return results.slice(0, count);
  }
}
