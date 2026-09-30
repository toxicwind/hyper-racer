import { RaceSuiteResult } from '../types.js';
import { StatisticsEngine } from '../core/stats.js';

export class TerminalColors {
  private static enabled = typeof process !== 'undefined'
    && !process.env['NO_COLOR']
    && (process.stdout ? Boolean(process.stdout.isTTY) : true);

  public static setEnabled(val: boolean): void {
    this.enabled = val;
  }

  public static isEnabled(): boolean {
    return this.enabled;
  }

  public static code(open: number, close: number, str: string): string {
    return this.enabled ? `\x1b[${open}m${str}\x1b[${close}m` : str;
  }

  public static bold(str: string): string { return this.code(1, 22, str); }
  public static dim(str: string): string { return this.code(2, 22, str); }
  public static italic(str: string): string { return this.code(3, 23, str); }
  public static underline(str: string): string { return this.code(4, 24, str); }

  public static black(str: string): string { return this.code(30, 39, str); }
  public static red(str: string): string { return this.code(31, 39, str); }
  public static green(str: string): string { return this.code(32, 39, str); }
  public static yellow(str: string): string { return this.code(33, 39, str); }
  public static blue(str: string): string { return this.code(34, 39, str); }
  public static magenta(str: string): string { return this.code(35, 39, str); }
  public static cyan(str: string): string { return this.code(36, 39, str); }
  public static white(str: string): string { return this.code(37, 39, str); }

  public static bgGreen(str: string): string { return this.code(42, 49, str); }
  public static bgRed(str: string): string { return this.code(41, 49, str); }
  public static bgCyan(str: string): string { return this.code(46, 49, str); }
  public static bgBlack(str: string): string { return this.code(40, 49, str); }

  public static strip(str: string): string {
    return str.replace(/\x1b\[[0-9;]*m/g, '');
  }
}

export class TerminalReporter {
  public static render(suite: RaceSuiteResult): string {
    const c = TerminalColors;
    const lines: string[] = [];

    const width = 104;

    // Header Box
    lines.push(c.cyan('╭' + '─'.repeat(width - 2) + '╮'));
    const titleText = ` ⚡ HYPER-RACER LEADERBOARD: ${suite.title.toUpperCase()} `;
    lines.push(
      c.cyan('│') +
      c.bold(c.white(this.centerText(titleText, width - 2))) +
      c.cyan('│')
    );

    const subTitle = ` Runtime: ${suite.system.runtime.toUpperCase()} (${suite.system.runtimeVersion}) | OS: ${suite.system.os} (${suite.system.arch}) | Cores: ${suite.system.cpuCores} `;
    lines.push(
      c.cyan('│') +
      c.dim(this.centerText(subTitle, width - 2)) +
      c.cyan('│')
    );
    lines.push(c.cyan('├' + '─'.repeat(width - 2) + '┤'));

    // Table Column Definitions
    const cols = [
      { key: 'rank', label: 'Rank', width: 7, align: 'center' },
      { key: 'name', label: 'Candidate', width: 25, align: 'left' },
      { key: 'ops', label: 'Throughput (ops/s)', width: 22, align: 'right' },
      { key: 'median', label: 'Median Latency', width: 15, align: 'right' },
      { key: 'min', label: 'Min', width: 10, align: 'right' },
      { key: 'p95', label: 'p95', width: 10, align: 'right' },
      { key: 'speedup', label: 'Speedup', width: 15, align: 'right' },
      { key: 'status', label: 'Valid', width: 9, align: 'center' },
    ];

    // Format Table Header Row
    let headerRow = c.cyan('│');
    for (const col of cols) {
      headerRow += ' ' + c.bold(c.yellow(this.pad(col.label, col.width - 2, col.align as any))) + ' ' + c.cyan('│');
    }
    lines.push(headerRow);
    lines.push(c.cyan('├' + cols.map(col => '─'.repeat(col.width)).join('┼') + '┤'));

    // Render Candidate Rows
    for (const cand of suite.candidates) {
      const rankBadge = this.getRankMedal(cand.rank);
      const nameStyled = cand.isWinner
        ? c.bold(c.green(cand.name))
        : cand.isSlowest
          ? c.red(cand.name)
          : c.white(cand.name);

      const opsFormatted = `${StatisticsEngine.formatNumberWithCommas(cand.stats.opsPerSec)} ops/s`;
      const opsStyled = cand.isWinner ? c.bold(c.green(opsFormatted)) : c.white(opsFormatted);

      const medianFormatted = StatisticsEngine.formatNs(cand.stats.medianNs);
      const minFormatted = StatisticsEngine.formatNs(cand.stats.minNs);
      const p95Formatted = StatisticsEngine.formatNs(cand.stats.p95Ns);

      const speedupText = cand.isWinner
        ? `${cand.speedup.toFixed(2)}x (fastest)`
        : cand.isSlowest
          ? `1.00x (slowest)`
          : `${cand.speedup.toFixed(2)}x faster`;

      const speedupStyled = cand.isWinner
        ? c.bold(c.green(speedupText))
        : cand.isSlowest
          ? c.dim(c.red(speedupText))
          : c.yellow(speedupText);

      const statusBadge = cand.equivalence.passed
        ? c.green('✅ PASS')
        : c.bold(c.red('❌ FAIL'));

      const rowData: Record<string, string> = {
        rank: rankBadge,
        name: nameStyled,
        ops: opsStyled,
        median: medianFormatted,
        min: minFormatted,
        p95: p95Formatted,
        speedup: speedupStyled,
        status: statusBadge,
      };

      let rowStr = c.cyan('│');
      for (const col of cols) {
        const val = rowData[col.key] || '';
        rowStr += ' ' + this.padVisible(val, col.width - 2, col.align as any) + ' ' + c.cyan('│');
      }
      lines.push(rowStr);
    }

    lines.push(c.cyan('├' + '─'.repeat(width - 2) + '┤'));

    // ASCII Relative Speed Visualization Bar
    lines.push(c.cyan('│') + c.bold(c.white('  Visual Throughput Comparison:')) + ' '.repeat(width - 33) + c.cyan('│'));
    const maxOps = suite.winner.stats.opsPerSec;
    const barWidth = 46;

    for (const cand of suite.candidates) {
      const ratio = maxOps > 0 ? cand.stats.opsPerSec / maxOps : 0;
      const filledLen = Math.max(1, Math.round(ratio * barWidth));
      const barChars = '█'.repeat(filledLen);
      const emptyChars = '░'.repeat(barWidth - filledLen);
      const barColored = cand.isWinner ? c.green(barChars) : cand.isSlowest ? c.red(barChars) : c.cyan(barChars);

      const nameLabel = this.pad(cand.name, 18, 'right');
      const pctLabel = `${(ratio * 100).toFixed(1)}%`;
      const fullBarLine = `   ${nameLabel} │${barColored}${c.dim(emptyChars)}│ ${pctLabel}`;
      lines.push(c.cyan('│') + this.padVisible(fullBarLine, width - 2, 'left') + c.cyan('│'));
    }

    lines.push(c.cyan('├' + '─'.repeat(width - 2) + '┤'));

    // Winner Summary Banner
    const winnerLead = suite.winner.speedup;
    const summaryMsg = ` 🏆 WINNER: [${suite.winner.name}] is ${c.bold(c.green(winnerLead.toFixed(2) + 'x faster'))} than slowest candidate [${suite.slowest.name}].`;
    lines.push(c.cyan('│') + this.padVisible(summaryMsg, width - 2, 'left') + c.cyan('│'));

    const latencyDiff = ` (Median Latency: ${StatisticsEngine.formatNs(suite.winner.stats.medianNs)} vs ${StatisticsEngine.formatNs(suite.slowest.stats.medianNs)})`;
    lines.push(c.cyan('│') + c.dim(this.padVisible(latencyDiff, width - 2, 'left')) + c.cyan('│'));

    lines.push(c.cyan('╰' + '─'.repeat(width - 2) + '╯'));

    return lines.join('\n');
  }

  private static getRankMedal(rank: number): string {
    switch (rank) {
      case 1:
        return '🥇 1';
      case 2:
        return '🥈 2';
      case 3:
        return '🥉 3';
      default:
        return `   ${rank}`;
    }
  }

  private static centerText(text: string, width: number): string {
    const visibleLength = TerminalColors.strip(text).length;
    if (visibleLength >= width) return text;
    const leftPad = Math.floor((width - visibleLength) / 2);
    const rightPad = width - visibleLength - leftPad;
    return ' '.repeat(leftPad) + text + ' '.repeat(rightPad);
  }

  private static pad(text: string, width: number, align: 'left' | 'right' | 'center'): string {
    if (text.length >= width) return text.slice(0, width);
    const diff = width - text.length;
    if (align === 'right') return ' '.repeat(diff) + text;
    if (align === 'center') {
      const left = Math.floor(diff / 2);
      return ' '.repeat(left) + text + ' '.repeat(diff - left);
    }
    return text + ' '.repeat(diff);
  }

  private static padVisible(text: string, width: number, align: 'left' | 'right' | 'center'): string {
    const visibleLength = TerminalColors.strip(text).length;
    if (visibleLength >= width) return text;
    const diff = width - visibleLength;
    if (align === 'right') return ' '.repeat(diff) + text;
    if (align === 'center') {
      const left = Math.floor(diff / 2);
      return ' '.repeat(left) + text + ' '.repeat(diff - left);
    }
    return text + ' '.repeat(diff);
  }
}
