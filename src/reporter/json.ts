import { CIComparisonResult, CIDiffItem, CIRegressionThresholds, RaceSuiteResult } from '../types.js';

export interface SerializedRaceSuite {
  schemaVersion: '1.0.0';
  suite: RaceSuiteResult;
}

export class JsonReporter {
  public static serialize(suite: RaceSuiteResult, pretty: boolean = true): string {
    const payload: SerializedRaceSuite = {
      schemaVersion: '1.0.0',
      suite,
    };
    return JSON.stringify(payload, null, pretty ? 2 : 0);
  }

  public static deserialize(jsonString: string): SerializedRaceSuite {
    const parsed = JSON.parse(jsonString);
    if (!parsed || parsed.schemaVersion !== '1.0.0' || !parsed.suite) {
      throw new Error('Invalid hyper-racer JSON report schema.');
    }
    return parsed as SerializedRaceSuite;
  }

  public static compareRuns(
    baseline: RaceSuiteResult,
    current: RaceSuiteResult,
    thresholds: CIRegressionThresholds = { maxThroughputDropPct: 5.0, maxLatencyIncreasePct: 8.0 },
  ): CIComparisonResult {
    const diffs: CIDiffItem[] = [];
    let hasRegression = false;

    const baselineMap = new Map(baseline.candidates.map(c => [c.name, c]));

    for (const curr of current.candidates) {
      const base = baselineMap.get(curr.name);
      if (!base) continue;

      const baseOps = base.stats.opsPerSec;
      const currOps = curr.stats.opsPerSec;
      const deltaPct = baseOps > 0 ? ((currOps - baseOps) / baseOps) * 100 : 0;

      const regressed = deltaPct < -thresholds.maxThroughputDropPct;
      const improved = deltaPct > thresholds.maxThroughputDropPct;

      if (regressed) {
        hasRegression = true;
      }

      diffs.push({
        candidateName: curr.name,
        baselineOps: baseOps,
        currentOps: currOps,
        deltaPct: Number(deltaPct.toFixed(2)),
        regressed,
        improved,
      });
    }

    const summary = hasRegression
      ? `🚨 CI Benchmark Regression: One or more candidates dropped beyond the ${thresholds.maxThroughputDropPct}% threshold.`
      : `✅ CI Benchmark Passed: No performance regressions detected across verified candidates.`;

    return {
      passed: !hasRegression,
      suiteTitle: current.title,
      summary,
      diffs,
    };
  }

  public static generateCIDiffMarkdown(comparison: CIComparisonResult): string {
    const lines: string[] = [];
    lines.push(`### ${comparison.summary}`);
    lines.push('');
    lines.push('| Candidate | Baseline ops/s | Current ops/s | Delta | Status |');
    lines.push('| :--- | ---: | ---: | ---: | :---: |');

    for (const d of comparison.diffs) {
      const deltaFormatted = d.deltaPct >= 0 ? `+${d.deltaPct.toFixed(2)}%` : `${d.deltaPct.toFixed(2)}%`;
      const statusBadge = d.regressed ? '❌ REGRESSED' : d.improved ? '🚀 IMPROVED' : '✅ STABLE';
      lines.push(
        `| **${d.candidateName}** | ${d.baselineOps.toLocaleString()} | ${d.currentOps.toLocaleString()} | ${deltaFormatted} | ${statusBadge} |`
      );
    }
    return lines.join('\n');
  }
}
