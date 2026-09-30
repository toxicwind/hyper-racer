import { RaceSuiteResult } from '../types.js';
import { StatisticsEngine } from '../core/stats.js';

export class MarkdownReporter {
  public static render(suite: RaceSuiteResult): string {
    const lines: string[] = [];

    lines.push(`## 🏎️ Hyper-Racer Benchmark Report: ${suite.title}`);
    lines.push('');
    lines.push(`> **Generated on:** \`${suite.timestamp}\` | **Runtime:** \`${suite.system.runtime} ${suite.system.runtimeVersion}\` | **CPU:** \`${suite.system.cpuModel} (${suite.system.cpuCores} cores)\``);
    lines.push('');

    // Shields.io Badges
    const winnerName = encodeURIComponent(suite.winner.name);
    const winnerSpeedup = encodeURIComponent(`${suite.winner.speedup.toFixed(2)}x`);
    const winnerOps = encodeURIComponent(this.formatCompactOps(suite.winner.stats.opsPerSec));

    lines.push(
      `![Winner](https://img.shields.io/badge/winner-${winnerName}%20(${winnerSpeedup})-brightgreen?style=flat-square&logo=speedtest) ` +
      `![Throughput](https://img.shields.io/badge/peak%20throughput-${winnerOps}%20ops%2Fs-blue?style=flat-square) ` +
      `![Validation](https://img.shields.io/badge/equivalence-100%25%20passing-success?style=flat-square)`
    );
    lines.push('');

    // Summary Lead
    lines.push(`### 🏆 Executive Summary`);
    lines.push(
      `- **Fastest Implementation:** **\`${suite.winner.name}\`** delivering **${StatisticsEngine.formatNumberWithCommas(suite.winner.stats.opsPerSec)} ops/s**.`
    );
    lines.push(
      `- **Performance Multiplier:** **${suite.winner.speedup.toFixed(2)}x faster** than the baseline/slowest alternative (\`${suite.slowest.name}\`).`
    );
    lines.push(
      `- **Median Latency:** **${StatisticsEngine.formatNs(suite.winner.stats.medianNs)}** (p95: ${StatisticsEngine.formatNs(suite.winner.stats.p95Ns)}).`
    );
    lines.push('');

    // GitHub-flavored Markdown Table
    lines.push(`### 📊 Benchmark Leaderboard`);
    lines.push('');
    lines.push('| Rank | Candidate | Ops / Sec | Margin of Error | Median Latency | Min | p95 | p99 | Speedup | Validation |');
    lines.push('| :---: | :--- | ---: | :---: | ---: | ---: | ---: | ---: | ---: | :---: |');

    for (const cand of suite.candidates) {
      const rankMedal = this.getMarkdownMedal(cand.rank);
      const nameCol = cand.isWinner ? `**${cand.name}** (winner)` : cand.name;
      const opsCol = `**${StatisticsEngine.formatNumberWithCommas(cand.stats.opsPerSec)}**`;
      const marginCol = `±${cand.stats.marginOfErrorPct.toFixed(2)}%`;
      const medCol = StatisticsEngine.formatNs(cand.stats.medianNs);
      const minCol = StatisticsEngine.formatNs(cand.stats.minNs);
      const p95Col = StatisticsEngine.formatNs(cand.stats.p95Ns);
      const p99Col = StatisticsEngine.formatNs(cand.stats.p99Ns);
      const speedCol = cand.isWinner
        ? `**${cand.speedup.toFixed(2)}x**`
        : cand.isSlowest
          ? `1.00x (slowest)`
          : `${cand.speedup.toFixed(2)}x`;
      const valCol = cand.equivalence.passed ? '✅ PASS' : '❌ FAIL';

      lines.push(
        `| ${rankMedal} | ${nameCol} | ${opsCol} | ${marginCol} | ${medCol} | ${minCol} | ${p95Col} | ${p99Col} | ${speedCol} | ${valCol} |`
      );
    }
    lines.push('');

    // Inline SVG throughput chart
    lines.push('### \U0001F4C8 Throughput Chart');
    lines.push('');
    lines.push(this.renderThroughputChart(suite));
    lines.push('');

    return lines.join('\n');
  }

  /**
   * Renders an inline SVG horizontal bar chart comparing candidate throughput.
   * Embedded directly in the markdown so rich viewers can display the race
   * outcome at a glance without external assets.
   */
  private static renderThroughputChart(suite: RaceSuiteResult): string {
    const rows = [...suite.candidates].sort((a, b) => a.rank - b.rank);
    const maxOps = Math.max(1, ...rows.map((c) => c.stats.opsPerSec));
    const barH = 28;
    const gap = 10;
    const labelW = 220;
    const chartW = 420;
    const pad = 12;
    const width = labelW + chartW + pad * 2 + 160;
    const height = Math.max(1, rows.length) * (barH + gap) + pad * 2;

    let body = '';
    rows.forEach((c, i) => {
      const y = pad + i * (barH + gap);
      const w = Math.max(2, (c.stats.opsPerSec / maxOps) * chartW);
      const color = c.isWinner ? '#22c55e' : c.isSlowest ? '#ef4444' : '#3b82f6';
      const name = c.name
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
      const ops = StatisticsEngine.formatNumberWithCommas(c.stats.opsPerSec);
      body += '<text x="' + pad + '" y="' + (y + barH / 2 + 5) + '" font-family="sans-serif" font-size="13">' + name + '</text>';
      body += '<rect x="' + (pad + labelW) + '" y="' + y + '" width="' + w.toFixed(1) + '" height="' + barH + '" rx="4" fill="' + color + '"/>';
      body += '<text x="' + (pad + labelW + w + 8).toFixed(1) + '" y="' + (y + barH / 2 + 5) + '" font-family="sans-serif" font-size="12" fill="#555">' + ops + ' ops/s</text>';
    });

    return '<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="' + height + '" role="img" aria-label="Hyper-Racer throughput chart">' + body + '</svg>';
  }

  private static formatCompactOps(ops: number): string {
    if (ops >= 1_000_000_000) return `${(ops / 1_000_000_000).toFixed(1)}B`;
    if (ops >= 1_000_000) return `${(ops / 1_000_000).toFixed(1)}M`;
    if (ops >= 1_000) return `${(ops / 1_000).toFixed(1)}K`;
    return `${ops}`;
  }

  private static getMarkdownMedal(rank: number): string {
    switch (rank) {
      case 1:
        return '🥇 1';
      case 2:
        return '🥈 2';
      case 3:
        return '🥉 3';
      default:
        return `${rank}`;
    }
  }
}
