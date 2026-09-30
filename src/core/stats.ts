/**
 * HyperRacer - Rigorous Statistical Analysis & Outlier Filtering Engine
 * Implements Tukey's IQR fences, Hampel (MAD) filter, Student's t 95% CI,
 * Welch's two-sample t-test, percentiles (p25, p50, p75, p90, p95, p99),
 * and relative speedup comparison matrix calculations.
 */

import {
  ComparisonMatrix,
  HistogramBucket,
  OutlierMethod,
  PairwiseComparison,
  StatsReport,
} from '../types/index.js';

// ============================================================================
// Mathematical Constants & Lookup Tables
// ============================================================================

/**
 * Two-tailed Student's t critical values for 95% confidence interval (alpha = 0.05).
 * Keys represent degrees of freedom (df = N - 1).
 */
const STUDENT_T_TABLE_95: Record<number, number> = {
  1: 12.706,
  2: 4.303,
  3: 3.182,
  4: 2.776,
  5: 2.571,
  6: 2.447,
  7: 2.365,
  8: 2.306,
  9: 2.262,
  10: 2.228,
  11: 2.201,
  12: 2.179,
  13: 2.16,
  14: 2.145,
  15: 2.131,
  16: 2.12,
  17: 2.11,
  18: 2.101,
  19: 2.093,
  20: 2.086,
  21: 2.08,
  22: 2.074,
  23: 2.069,
  24: 2.064,
  25: 2.06,
  26: 2.056,
  27: 2.052,
  28: 2.048,
  29: 2.045,
  30: 2.042,
};

/**
 * Obtains the two-tailed 95% critical value t_crit for a given degree of freedom.
 * Uses exact lookup for df <= 30, and high-precision asymptotic approximation for df > 30.
 */
export function getStudentTCriticalValue95(df: number): number {
  if (df <= 0) return 1.96;
  const roundedDf = Math.round(df);
  if (roundedDf in STUDENT_T_TABLE_95) {
    return STUDENT_T_TABLE_95[roundedDf]!;
  }
  // Asymptotic expansion for Student t critical value
  return 1.95996 + 2.37227 / df + 2.8225 / (df * df);
}

// ============================================================================
// Core Statistical Functions
// ============================================================================

/**
 * Computes the p-th percentile from a pre-sorted array of numbers using
 * linear interpolation between adjacent ranks (R type 7 / NumPy / Excel default).
 *
 * @param sorted Pre-sorted ascending array of numbers
 * @param p Desired percentile between 0.0 and 1.0 (or 0 and 100)
 */
export function calculatePercentile(sorted: number[], p: number): number {
  const n = sorted.length;
  if (n === 0) return 0;
  if (n === 1) return sorted[0]!;

  const normalizedP = p > 1 ? p / 100 : p;
  const clampedP = Math.max(0, Math.min(1, normalizedP));

  const index = clampedP * (n - 1);
  const lower = Math.floor(index);
  const upper = lower + 1;
  const weight = index - lower;

  if (upper >= n) {
    return sorted[lower]!;
  }

  return sorted[lower]! + weight * (sorted[upper]! - sorted[lower]!);
}

/**
 * Calculates the arithmetic mean of a number array.
 */
export function calculateMean(samples: number[]): number {
  if (samples.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) {
    sum += samples[i]!;
  }
  return sum / samples.length;
}

/**
 * Calculates sample variance and sample standard deviation using
 * a two-pass numerically stable algorithm.
 */
export function calculateVarianceAndStdDev(
  samples: number[],
  mean?: number
): { variance: number; stdDev: number } {
  const n = samples.length;
  if (n <= 1) {
    return { variance: 0, stdDev: 0 };
  }

  const effectiveMean = mean !== undefined ? mean : calculateMean(samples);
  let sumSquaredDiff = 0;

  for (let i = 0; i < n; i++) {
    const diff = samples[i]! - effectiveMean;
    sumSquaredDiff += diff * diff;
  }

  const variance = sumSquaredDiff / (n - 1);
  const stdDev = Math.sqrt(variance);

  return { variance, stdDev };
}

// ============================================================================
// Outlier Detection & Filtering
// ============================================================================

/**
 * Filters outliers using Tukey's Interquartile Range (IQR) fence method.
 * Lower fence = Q1 - (threshold * IQR), clamped to >= 0 for timing.
 * Upper fence = Q3 + (threshold * IQR).
 *
 * @param samples Array of numbers (does not need to be pre-sorted)
 * @param threshold IQR multiplier (default: 1.5 for standard outliers, 3.0 for extreme)
 */
export function filterOutliersIQR(
  samples: number[],
  threshold: number = 1.5
): { filtered: number[]; outliers: number[] } {
  if (samples.length < 4) {
    return { filtered: [...samples].sort((a, b) => a - b), outliers: [] };
  }

  const sorted = [...samples].sort((a, b) => a - b);
  const q1 = calculatePercentile(sorted, 0.25);
  const q3 = calculatePercentile(sorted, 0.75);
  const iqr = q3 - q1;

  const lowerFence = Math.max(0, q1 - threshold * iqr);
  const upperFence = q3 + threshold * iqr;

  const filtered: number[] = [];
  const outliers: number[] = [];

  for (let i = 0; i < sorted.length; i++) {
    const val = sorted[i]!;
    if (val >= lowerFence && val <= upperFence) {
      filtered.push(val);
    } else {
      outliers.push(val);
    }
  }

  // Safety fallback: if aggressive filtering stripped > 60% of samples, retain original
  if (filtered.length < Math.max(3, Math.floor(samples.length * 0.4))) {
    return { filtered: sorted, outliers: [] };
  }

  return { filtered, outliers };
}

/**
 * Filters outliers using the Hampel Identifier (Median Absolute Deviation / MAD).
 * Especially resilient against asymmetric multi-modal timing spikes caused by GC or context switching.
 *
 * @param samples Array of numbers
 * @param thresholdMultiplier Number of MADs away from median (default: 3.0)
 */
export function filterOutliersHampel(
  samples: number[],
  thresholdMultiplier: number = 3.0
): { filtered: number[]; outliers: number[] } {
  if (samples.length < 4) {
    return { filtered: [...samples].sort((a, b) => a - b), outliers: [] };
  }

  const sorted = [...samples].sort((a, b) => a - b);
  const median = calculatePercentile(sorted, 0.5);

  const absDevs = sorted.map((x) => Math.abs(x - median)).sort((a, b) => a - b);
  const mad = calculatePercentile(absDevs, 0.5);

  const scale = 1.4826 * mad;

  if (scale === 0) {
    const { stdDev } = calculateVarianceAndStdDev(sorted, median);
    if (stdDev === 0) {
      return { filtered: sorted, outliers: [] };
    }
    const boundary = thresholdMultiplier * stdDev;
    const filtered: number[] = [];
    const outliers: number[] = [];
    for (const val of sorted) {
      if (Math.abs(val - median) <= boundary) {
        filtered.push(val);
      } else {
        outliers.push(val);
      }
    }
    return { filtered, outliers };
  }

  const boundary = thresholdMultiplier * scale;
  const filtered: number[] = [];
  const outliers: number[] = [];

  for (let i = 0; i < sorted.length; i++) {
    const val = sorted[i]!;
    if (Math.abs(val - median) <= boundary) {
      filtered.push(val);
    } else {
      outliers.push(val);
    }
  }

  if (filtered.length < Math.max(3, Math.floor(samples.length * 0.4))) {
    return { filtered: sorted, outliers: [] };
  }

  return { filtered, outliers };
}

/**
 * Dispatches outlier filtering using the chosen OutlierMethod.
 */
export function filterOutliers(
  samples: number[],
  method: OutlierMethod = 'iqr',
  threshold?: number
): { filtered: number[]; outliers: number[] } {
  switch (method) {
    case 'iqr':
      return filterOutliersIQR(samples, threshold ?? 1.5);
    case 'hampel':
      return filterOutliersHampel(samples, threshold ?? 3.0);
    case 'none':
    default:
      return { filtered: [...samples].sort((a, b) => a - b), outliers: [] };
  }
}

// ============================================================================
// Frequency Distribution Histogram
// ============================================================================

/**
 * Builds frequency distribution histogram buckets using the Freedman-Diaconis rule.
 */
export function buildHistogram(filteredSamples: number[], bucketCount?: number): HistogramBucket[] {
  const n = filteredSamples.length;
  if (n === 0) return [];

  const min = filteredSamples[0]!;
  const max = filteredSamples[n - 1]!;

  if (min === max) {
    return [
      {
        fromNs: min,
        toNs: max,
        count: n,
        percentage: 100,
      },
    ];
  }

  let k = bucketCount;
  if (!k || k <= 0) {
    const q1 = calculatePercentile(filteredSamples, 0.25);
    const q3 = calculatePercentile(filteredSamples, 0.75);
    const iqr = q3 - q1;

    if (iqr > 0) {
      const binWidth = (2 * iqr) / Math.cbrt(n);
      k = Math.max(3, Math.min(10, Math.ceil((max - min) / binWidth)));
    } else {
      k = Math.max(3, Math.min(10, Math.ceil(Math.log2(n) + 1)));
    }
  }

  const range = max - min;
  const step = range / k;
  const buckets: HistogramBucket[] = [];

  for (let i = 0; i < k; i++) {
    const fromNs = min + i * step;
    const toNs = i === k - 1 ? max : min + (i + 1) * step;
    buckets.push({
      fromNs,
      toNs,
      count: 0,
      percentage: 0,
    });
  }

  for (let s = 0; s < n; s++) {
    const val = filteredSamples[s]!;
    let placed = false;
    for (let b = 0; b < k; b++) {
      if (b === k - 1) {
        if (val >= buckets[b]!.fromNs && val <= buckets[b]!.toNs) {
          buckets[b]!.count++;
          placed = true;
          break;
        }
      } else {
        if (val >= buckets[b]!.fromNs && val < buckets[b]!.toNs) {
          buckets[b]!.count++;
          placed = true;
          break;
        }
      }
    }
    if (!placed) {
      buckets[k - 1]!.count++;
    }
  }

  for (let i = 0; i < k; i++) {
    buckets[i]!.percentage = Number(((buckets[i]!.count / n) * 100).toFixed(1));
  }

  return buckets;
}

// ============================================================================
// Comprehensive Stats Calculation
// ============================================================================

export interface StatsCalculationOptions {
  iterations?: number;
  outlierMethod?: OutlierMethod;
  outlierThreshold?: number;
  fastestMeanNs?: number;
  slowestMeanNs?: number;
}

/**
 * Calculates a complete, statistically rigorous StatsReport from raw execution samples.
 */
export function calculateStatsReport(
  rawSamples: number[],
  options: StatsCalculationOptions = {}
): StatsReport {
  const iterations = options.iterations ?? rawSamples.length;
  const { filtered, outliers } = filterOutliers(
    rawSamples,
    options.outlierMethod ?? 'iqr',
    options.outlierThreshold
  );

  const n = filtered.length;
  if (n === 0) {
    return {
      iterations,
      sampleCount: 0,
      outlierCount: rawSamples.length,
      totalTimeNs: 0,
      minNs: 0,
      maxNs: 0,
      meanNs: 0,
      medianNs: 0,
      varianceNs: 0,
      stdDevNs: 0,
      standardErrorNs: 0,
      marginOfErrorNs: 0,
      relativeMarginOfErrorPct: 0,
      marginOfErrorPct: 0,
      confidenceInterval95: [0, 0],
      p25Ns: 0,
      p50Ns: 0,
      p75Ns: 0,
      p90Ns: 0,
      p95Ns: 0,
      p99Ns: 0,
      iqrNs: 0,
      opsPerSec: 0,
      speedupRelativeFastest: 1.0,
      speedupRelativeSlowest: 1.0,
      histogram: [],
    };
  }

  let totalTimeNs = 0;
  for (let i = 0; i < n; i++) {
    totalTimeNs += filtered[i]!;
  }

  const minNs = filtered[0]!;
  const maxNs = filtered[n - 1]!;
  const meanNs = totalTimeNs / n;
  const medianNs = calculatePercentile(filtered, 0.5);

  const { variance, stdDev } = calculateVarianceAndStdDev(filtered, meanNs);

  const standardErrorNs = n > 0 ? stdDev / Math.sqrt(n) : 0;
  const df = Math.max(1, n - 1);
  const tCrit = getStudentTCriticalValue95(df);
  const marginOfErrorNs = tCrit * standardErrorNs;
  const relativeMarginOfErrorPct = meanNs > 0 ? (marginOfErrorNs / meanNs) * 100 : 0;
  const confidenceInterval95: [number, number] = [
    Math.max(0, meanNs - marginOfErrorNs),
    meanNs + marginOfErrorNs,
  ];

  const p25Ns = calculatePercentile(filtered, 0.25);
  const p50Ns = medianNs;
  const p75Ns = calculatePercentile(filtered, 0.75);
  const p90Ns = calculatePercentile(filtered, 0.9);
  const p95Ns = calculatePercentile(filtered, 0.95);
  const p99Ns = calculatePercentile(filtered, 0.99);
  const iqrNs = p75Ns - p25Ns;

  const opsPerSec = meanNs > 0 ? 1_000_000_000 / meanNs : 0;

  const fastestMean = options.fastestMeanNs && options.fastestMeanNs > 0 ? options.fastestMeanNs : meanNs;
  const slowestMean = options.slowestMeanNs && options.slowestMeanNs > 0 ? options.slowestMeanNs : meanNs;

  const speedupRelativeFastest = meanNs > 0 ? fastestMean / meanNs : 1.0;
  const speedupRelativeSlowest = meanNs > 0 ? slowestMean / meanNs : 1.0;

  const histogram = buildHistogram(filtered);

  return {
    iterations,
    sampleCount: n,
    outlierCount: outliers.length,
    totalTimeNs,
    minNs,
    maxNs,
    meanNs,
    medianNs,
    varianceNs: variance,
    stdDevNs: stdDev,
    standardErrorNs,
    marginOfErrorNs,
    relativeMarginOfErrorPct,
    marginOfErrorPct: relativeMarginOfErrorPct,
    confidenceInterval95,
    p25Ns,
    p50Ns,
    p75Ns,
    p90Ns,
    p95Ns,
    p99Ns,
    iqrNs,
    opsPerSec,
    speedupRelativeFastest,
    speedupRelativeSlowest,
    histogram,
  };
}

// ============================================================================
// Welch's Two-Sample t-Test & Pairwise Significance
// ============================================================================

/**
 * Standard error function approximation (Abramowitz & Stegun 7.1.26, max error < 1.5e-7).
 */
function errorFunction(x: number): number {
  const a1 = 0.254829592;
  const a2 = -0.284496736;
  const a3 = 1.421413741;
  const a4 = -1.453152027;
  const a5 = 1.061405429;
  const p = 0.3275911;

  const sign = x < 0 ? -1 : 1;
  const absX = Math.abs(x);
  const t = 1.0 / (1.0 + p * absX);
  const y = 1.0 - ((((a5 * t + a4) * t + a3) * t + a2) * t + a1) * t * Math.exp(-absX * absX);
  return sign * y;
}

/**
 * Cumulative Distribution Function for standard normal distribution N(0, 1).
 */
function standardNormalCdf(z: number): number {
  return 0.5 * (1.0 + errorFunction(z / Math.SQRT2));
}

/**
 * Computes two-tailed p-value from t-statistic and degrees of freedom using Hill's transformation.
 */
function tDistributionToPValue(t: number, df: number): number {
  const absT = Math.abs(t);
  if (df <= 0) return 1.0;
  const z = (absT * (1.0 - 1.0 / (4.0 * df))) / Math.sqrt(1.0 + (absT * absT) / (2.0 * df));
  const p = 2.0 * (1.0 - standardNormalCdf(z));
  return Math.min(1.0, Math.max(0.0, p));
}

/**
 * Performs Welch's two-sample t-test between two sets of timing measurements.
 * Does not assume equal population variances.
 */
export function computeWelchTTest(
  sampleA: number[],
  sampleB: number[]
): { tStatistic: number; degreesOfFreedom: number; pValue: number; statisticallySignificant: boolean } {
  const nA = sampleA.length;
  const nB = sampleB.length;

  if (nA < 2 || nB < 2) {
    return { tStatistic: 0, degreesOfFreedom: 1, pValue: 1.0, statisticallySignificant: false };
  }

  const meanA = calculateMean(sampleA);
  const meanB = calculateMean(sampleB);
  const varA = calculateVarianceAndStdDev(sampleA, meanA).variance;
  const varB = calculateVarianceAndStdDev(sampleB, meanB).variance;

  const seA = varA / nA;
  const seB = varB / nB;
  const denom = Math.sqrt(seA + seB);

  if (denom === 0) {
    return {
      tStatistic: 0,
      degreesOfFreedom: nA + nB - 2,
      pValue: meanA === meanB ? 1.0 : 0.0,
      statisticallySignificant: meanA !== meanB,
    };
  }

  const t = (meanA - meanB) / denom;

  // Welch-Satterthwaite degrees of freedom equation
  const numeratorDf = Math.pow(seA + seB, 2);
  const denominatorDf = Math.pow(seA, 2) / (nA - 1) + Math.pow(seB, 2) / (nB - 1);
  const df = denominatorDf > 0 ? numeratorDf / denominatorDf : 1;

  const pValue = tDistributionToPValue(t, df);
  const statisticallySignificant = pValue < 0.05;

  return {
    tStatistic: t,
    degreesOfFreedom: df,
    pValue,
    statisticallySignificant,
  };
}

// ============================================================================
// Cross-Candidate Comparison Matrix
// ============================================================================

export interface CandidateForComparison {
  name: string;
  stats: StatsReport;
  filteredSamples: number[];
}

/**
 * Computes the complete cross-candidate pairwise comparison and ranking matrix.
 */
export function computeComparisonMatrix(candidates: CandidateForComparison[]): ComparisonMatrix {
  if (candidates.length === 0) {
    return {
      fastestName: '',
      slowestName: '',
      pairwise: [],
      relativeRanks: [],
    };
  }

  // Sort by opsPerSec descending (meanNs ascending)
  const sorted = [...candidates].sort((a, b) => b.stats.opsPerSec - a.stats.opsPerSec);
  const fastest = sorted[0]!;
  const slowest = sorted[sorted.length - 1]!;

  const relativeRanks = sorted.map((c, index) => ({
    name: c.name,
    rank: index + 1,
    opsPerSec: c.stats.opsPerSec,
    meanNs: c.stats.meanNs,
    speedup: slowest.stats.meanNs > 0 ? slowest.stats.meanNs / c.stats.meanNs : 1.0,
  }));

  const pairwise: PairwiseComparison[] = [];

  for (let i = 0; i < candidates.length; i++) {
    for (let j = i + 1; j < candidates.length; j++) {
      const candA = candidates[i]!;
      const candB = candidates[j]!;

      const meanA = candA.stats.meanNs;
      const meanB = candB.stats.meanNs;

      const faster = meanA <= meanB ? candA.name : candB.name;
      const slower = meanA <= meanB ? candB.name : candA.name;
      const fastMean = Math.min(meanA, meanB);
      const slowMean = Math.max(meanA, meanB);

      const ratio = fastMean > 0 ? slowMean / fastMean : 1.0;
      const percentDiff = slowMean > 0 ? ((slowMean - fastMean) / slowMean) * 100 : 0;

      const tTest = computeWelchTTest(candA.filteredSamples, candB.filteredSamples);

      pairwise.push({
        candidateA: candA.name,
        candidateB: candB.name,
        faster,
        slower,
        ratio: Number(ratio.toFixed(2)),
        percentDifference: Number(percentDiff.toFixed(2)),
        statisticallySignificant: tTest.statisticallySignificant,
        tStatistic: Number(tTest.tStatistic.toFixed(3)),
        pValue: Number(tTest.pValue.toFixed(4)),
      });
    }
  }

  return {
    fastestName: fastest.name,
    slowestName: slowest.name,
    pairwise,
    relativeRanks,
  };
}

/**
 * StatisticsEngine — descriptive statistics over raw nanosecond samples.
 * `compute` runs the full pipeline (outlier filtering + StatsReport);
 * `formatNs` / `formatNumberWithCommas` render values for reporters.
 */
export class StatisticsEngine {
  static compute(rawSamples: number[], options: StatsCalculationOptions = {}): StatsReport {
    if (rawSamples.length === 0) {
      throw new Error('Cannot compute statistics on an empty sample set.');
    }
    return calculateStatsReport(rawSamples, options);
  }

  static percentile(sorted: number[], p: number): number {
    return calculatePercentile(sorted, p);
  }

  static formatNs(ns: number): string {
    if (ns < 1000) {
      return `${ns.toFixed(2)} ns`;
    }
    const us = ns / 1000;
    if (us < 1000) {
      return `${us.toFixed(2)} µs`;
    }
    const ms = us / 1000;
    if (ms < 1000) {
      return `${ms.toFixed(2)} ms`;
    }
    const s = ms / 1000;
    return `${s.toFixed(2)} s`;
  }

  static formatNumberWithCommas(num: number): string {
    return num.toLocaleString('en-US');
  }
}
