/**
 * @file invariant.ts
 * @module hyper-racer/verifier/invariant
 * @description Differential invariant verification and candidate disqualification engine for Bun and Node.js.
 * Executes candidate algorithms with identical test vectors, catches subtle correctness bugs,
 * generates forensic diffs and reproducible test snippets, and disqualifies broken implementations.
 */

import { diff, formatValue } from './diff.js';
import type { DiffOptions, DiffResult } from './diff.js';
import { generateFuzzMatrix, shrinkFailingInput } from './fuzzer.js';
import type { Generator } from './fuzzer.js';

export type CandidateFunction<TArgs extends any[] = any[], TReturn = any> = (
  ...args: TArgs
) => TReturn | Promise<TReturn>;

export interface Candidate<TArgs extends any[] = any[], TReturn = any> {
  name: string;
  fn: CandidateFunction<TArgs, TReturn>;
  metadata?: Record<string, unknown>;
}

export type CandidateInput<TArgs extends any[] = any[], TReturn = any> =
  | Candidate<TArgs, TReturn>[]
  | Record<string, CandidateFunction<TArgs, TReturn>>;

export interface InvariantRule<TArgs extends any[] = any[], TReturn = any> {
  /** Name of the invariant rule */
  name: string;
  /** Optional human-readable description */
  description?: string;
  /**
   * Verification assertion. Return false or throw an error to fail the invariant.
   */
  assert: (
    output: TReturn,
    input: TArgs,
    candidateName: string
  ) => boolean | void | Promise<boolean | void>;
}

export interface VerifyEquivalenceOptions<TArgs extends any[] = any[], TReturn = any> {
  /**
   * Name of candidate to treat as the ground-truth baseline,
   * or a dedicated baseline reference function.
   * If omitted, the first candidate in the list is used as baseline.
   */
  baseline?: string | CandidateFunction<TArgs, TReturn>;
  /** Fixed static test inputs */
  inputs?: TArgs[];
  /** Property-based input generators for fuzzing */
  generators?: Generator<any>[];
  /** Number of fuzz test vectors to generate (default 100) */
  fuzzIterations?: number;
  /** PRNG seed for deterministic fuzzing (auto-generated if omitted) */
  seed?: number;
  /** Floating-point tolerance */
  epsilon?: number;
  /** Differentiate +0 and -0 */
  strictZero?: boolean;
  /** Custom invariant predicates applied to outputs */
  invariants?: InvariantRule<TArgs, TReturn>[];
  /** Per-call timeout in milliseconds to prevent hangs/deadlocks (default 5000ms) */
  timeoutMs?: number;
  /** Stop verification immediately on the first disqualification (default false) */
  stopOnFirstMismatch?: boolean;
  /** Attempt to shrink inputs when a violation is detected (default true) */
  shrink?: boolean;
  /** Enable ANSI colors in diff and summary reports */
  color?: boolean;
}

export type DisqualificationKind =
  | 'DIFFERENTIAL_MISMATCH'
  | 'UNEXPECTED_THROW'
  | 'MISSING_THROW'
  | 'TIMEOUT'
  | 'INVARIANT_VIOLATION';

export interface DisqualificationReason {
  kind: DisqualificationKind;
  message: string;
  inputIndex: number;
  failingInput: unknown[];
  shrunkInput?: unknown[];
  expectedOutput?: unknown;
  actualOutput?: unknown;
  expectedError?: unknown;
  actualError?: unknown;
  diffResult?: DiffResult;
  invariantName?: string;
  executionTimeMs: number;
}

export interface DisqualifiedCandidate {
  name: string;
  reason: DisqualificationReason;
}

export interface VerificationReport {
  passed: boolean;
  baselineName: string;
  validCandidates: string[];
  disqualified: DisqualifiedCandidate[];
  totalInputsTested: number;
  fuzzIterations: number;
  seed: number;
  durationMs: number;
  formattedSummary: string;
}

export interface InvariantViolationParams {
  candidateName: string;
  baselineName: string;
  inputIndex: number;
  failingInput: unknown[];
  shrunkInput?: unknown[];
  expectedOutput?: unknown;
  actualOutput?: unknown;
  diffResult?: DiffResult;
  seed: number;
  invariantName?: string;
  disqualificationKind: DisqualificationKind;
  customMessage?: string;
  color?: boolean;
}

/**
 * Custom error thrown when a candidate algorithm violates functional equivalence or an invariant.
 */
export class InvariantViolationError extends Error {
  public readonly candidateName: string;
  public readonly baselineName: string;
  public readonly inputIndex: number;
  public readonly failingInput: unknown[];
  public readonly shrunkInput?: unknown[];
  public readonly expectedOutput?: unknown;
  public readonly actualOutput?: unknown;
  public readonly diffResult?: DiffResult;
  public readonly seed: number;
  public readonly invariantName?: string;
  public readonly disqualificationKind: DisqualificationKind;
  public readonly reproductionCode: string;

  constructor(params: InvariantViolationParams) {
    const sep = '='.repeat(78);
    const header = `[hyper-racer] INVARIANT VIOLATION: Candidate '${params.candidateName}' DISQUALIFIED`;
    const details = [
      sep,
      header,
      sep,
      `Failed on input vector #${params.inputIndex} (Fuzzer seed: ${params.seed})`,
      `Violation Kind:  ${params.disqualificationKind}`,
      params.invariantName ? `Invariant Rule:  ${params.invariantName}` : null,
      `Baseline:        ${params.baselineName}`,
      `Disqualified:    ${params.candidateName}`,
      '',
      'INPUT ARGUMENTS:',
      formatValue(params.failingInput),
      params.shrunkInput
        ? `\nSHRUNK MINIMAL REPRODUCTION INPUT:\n${formatValue(params.shrunkInput)}`
        : null,
      '',
      params.diffResult ? params.diffResult.formattedReport : null,
      '',
      'REPRODUCTION TEST FIXTURE:',
    ]
      .filter((line) => line !== null)
      .join('\n');

    const reproSnippet = generateReproductionSnippet(params);
    const fullMessage = params.customMessage || `${details}\n${reproSnippet}\n${sep}`;

    super(fullMessage);
    this.name = 'InvariantViolationError';
    this.candidateName = params.candidateName;
    this.baselineName = params.baselineName;
    this.inputIndex = params.inputIndex;
    this.failingInput = params.failingInput;
    this.shrunkInput = params.shrunkInput;
    this.expectedOutput = params.expectedOutput;
    this.actualOutput = params.actualOutput;
    this.diffResult = params.diffResult;
    this.seed = params.seed;
    this.invariantName = params.invariantName;
    this.disqualificationKind = params.disqualificationKind;
    this.reproductionCode = reproSnippet;
  }
}

/**
 * Generate a standalone copy-pasteable JavaScript reproduction snippet for a failing input.
 */
function generateReproductionSnippet(params: InvariantViolationParams): string {
  const targetInput = params.shrunkInput ?? params.failingInput;
  const inputJson = formatValue(targetInput);

  return [
    '// --- Reproduction Test Fixture ---',
    `// Run this standalone test with seed ${params.seed} to reproduce the mismatch identically:`,
    `const args = ${inputJson};`,
    `const expected = await ${params.baselineName}(...args);`,
    `const actual   = await ${params.candidateName}(...args);`,
    'console.assert(deepEqual(expected, actual), "Outputs must match baseline");',
  ].join('\n');
}

/**
 * Deep clones input arguments to guarantee isolation between competing candidates.
 * Prevents in-place argument mutation in one candidate from polluting subsequent candidates.
 */
function cloneArgs<TArgs extends any[]>(args: TArgs): TArgs {
  try {
    return structuredClone(args);
  } catch {
    return args.map((arg) => {
      if (Array.isArray(arg)) return [...arg];
      if (arg !== null && typeof arg === 'object') return { ...arg };
      return arg;
    }) as TArgs;
  }
}

/**
 * Normalize candidate input formats into a uniform Candidate array.
 */
function normalizeCandidates<TArgs extends any[], TReturn>(
  raw: CandidateInput<TArgs, TReturn>
): Candidate<TArgs, TReturn>[] {
  if (Array.isArray(raw)) {
    if (raw.length === 0) {
      throw new Error('hyper-racer: verifyEquivalence requires at least one candidate.');
    }
    return raw;
  }

  const entries = Object.entries(raw);
  if (entries.length === 0) {
    throw new Error('hyper-racer: verifyEquivalence requires at least one candidate.');
  }

  return entries.map(([name, fn]) => ({ name, fn }));
}

/**
 * Execute a candidate function with an enforceable timeout.
 */
async function executeWithTimeout<TArgs extends any[], TReturn>(
  fn: CandidateFunction<TArgs, TReturn>,
  args: TArgs,
  timeoutMs: number
): Promise<{ status: 'ok'; value: TReturn; durationMs: number } | { status: 'error'; error: unknown; durationMs: number }> {
  const start = performance.now();

  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`Execution timed out after ${timeoutMs}ms`));
    }, timeoutMs);
  });

  try {
    const execPromise = Promise.resolve().then(() => fn(...args));
    const value = await Promise.race([execPromise, timeoutPromise]);
    const durationMs = performance.now() - start;
    return { status: 'ok', value, durationMs };
  } catch (error) {
    const durationMs = performance.now() - start;
    return { status: 'error', error, durationMs };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Verify functional equivalence across competing candidate algorithms.
 * Returns a full verification report and disqualifies defective candidates.
 */
export async function verifyEquivalence<TArgs extends any[] = any[], TReturn = any>(
  candidatesInput: CandidateInput<TArgs, TReturn>,
  options: VerifyEquivalenceOptions<TArgs, TReturn> = {}
): Promise<VerificationReport> {
  const startTime = performance.now();
  const allCandidates = normalizeCandidates(candidatesInput);

  // 1. Resolve Baseline
  let baselineCandidate: Candidate<TArgs, TReturn>;
  let competingCandidates: Candidate<TArgs, TReturn>[];

  if (typeof options.baseline === 'function') {
    baselineCandidate = {
      name: '[Reference Baseline]',
      fn: options.baseline,
    };
    competingCandidates = allCandidates;
  } else if (typeof options.baseline === 'string') {
    const found = allCandidates.find((c) => c.name === options.baseline);
    if (!found) {
      throw new Error(`hyper-racer: Specified baseline '${options.baseline}' was not found in candidate list.`);
    }
    baselineCandidate = found;
    competingCandidates = allCandidates.filter((c) => c.name !== options.baseline);
  } else {
    // Default to first candidate as baseline
    baselineCandidate = allCandidates[0]!;
    competingCandidates = allCandidates.slice(1);
  }

  // 2. Assemble Test Matrix (Static fixtures + Fuzz-generated vectors)
  const staticInputs: TArgs[] = options.inputs ? options.inputs.map((inp) => [...inp] as TArgs) : [];
  const fuzzIterations = options.fuzzIterations ?? 100;
  const seed = options.seed ?? ((Date.now() ^ (Math.random() * 0x100000000)) >>> 0);

  let generatedInputs: TArgs[] = [];
  if (options.generators && options.generators.length > 0 && fuzzIterations > 0) {
    const fuzzResult = generateFuzzMatrix(options.generators, {
      iterations: fuzzIterations,
      seed,
    });
    generatedInputs = fuzzResult.matrix as TArgs[];
  }

  const allInputs: TArgs[] = [...staticInputs, ...generatedInputs];
  if (allInputs.length === 0) {
    // If no inputs or generators were specified, provide a default void input
    allInputs.push([] as unknown as TArgs);
  }

  const timeoutMs = options.timeoutMs ?? 5000;
  const diffOpts: DiffOptions = {
    epsilon: options.epsilon,
    strictZero: options.strictZero,
    color: options.color,
  };

  const disqualifiedMap = new Map<string, DisqualifiedCandidate>();
  const validCandidateNames = new Set(competingCandidates.map((c) => c.name));

  // 3. Differential Test Execution Loop
  for (let inputIdx = 0; inputIdx < allInputs.length; inputIdx++) {
    const input = allInputs[inputIdx]!;

    // Execute Baseline with argument mutation protection
    const baselineInput = cloneArgs(input);
    const baselineResult = await executeWithTimeout(baselineCandidate.fn, baselineInput, timeoutMs);

    // Test each active competing candidate
    for (const candidate of competingCandidates) {
      if (disqualifiedMap.has(candidate.name)) {
        continue; // Already disqualified
      }

      const candidateInput = cloneArgs(input);
      const candidateResult = await executeWithTimeout(candidate.fn, candidateInput, timeoutMs);

      // Check for Timeout
      if (
        candidateResult.status === 'error' &&
        candidateResult.error instanceof Error &&
        candidateResult.error.message.includes('timed out')
      ) {
        const reason: DisqualificationReason = {
          kind: 'TIMEOUT',
          message: `Execution timed out after ${timeoutMs}ms`,
          inputIndex: inputIdx,
          failingInput: input,
          actualError: candidateResult.error,
          executionTimeMs: candidateResult.durationMs,
        };
        disqualifiedMap.set(candidate.name, { name: candidate.name, reason });
        validCandidateNames.delete(candidate.name);
        if (options.stopOnFirstMismatch) break;
        continue;
      }

      // Check for Throw Discrepancy
      if (baselineResult.status === 'ok' && candidateResult.status === 'error') {
        const reason: DisqualificationReason = {
          kind: 'UNEXPECTED_THROW',
          message: `Candidate threw unexpected error: ${(candidateResult.error as any)?.message || candidateResult.error}`,
          inputIndex: inputIdx,
          failingInput: input,
          expectedOutput: baselineResult.value,
          actualError: candidateResult.error,
          executionTimeMs: candidateResult.durationMs,
        };
        disqualifiedMap.set(candidate.name, { name: candidate.name, reason });
        validCandidateNames.delete(candidate.name);
        if (options.stopOnFirstMismatch) break;
        continue;
      }

      if (baselineResult.status === 'error' && candidateResult.status === 'ok') {
        const reason: DisqualificationReason = {
          kind: 'MISSING_THROW',
          message: `Candidate succeeded with value, but baseline threw error: ${(baselineResult.error as any)?.message || baselineResult.error}`,
          inputIndex: inputIdx,
          failingInput: input,
          expectedError: baselineResult.error,
          actualOutput: candidateResult.value,
          executionTimeMs: candidateResult.durationMs,
        };
        disqualifiedMap.set(candidate.name, { name: candidate.name, reason });
        validCandidateNames.delete(candidate.name);
        if (options.stopOnFirstMismatch) break;
        continue;
      }

      if (baselineResult.status === 'error' && candidateResult.status === 'error') {
        // Both threw - verify error structural equivalence
        const errorDiff = diff(baselineResult.error, candidateResult.error, diffOpts);
        if (!errorDiff.equal) {
          const reason: DisqualificationReason = {
            kind: 'DIFFERENTIAL_MISMATCH',
            message: 'Both threw, but error structures differ from baseline',
            inputIndex: inputIdx,
            failingInput: input,
            expectedError: baselineResult.error,
            actualError: candidateResult.error,
            diffResult: errorDiff,
            executionTimeMs: candidateResult.durationMs,
          };
          disqualifiedMap.set(candidate.name, { name: candidate.name, reason });
          validCandidateNames.delete(candidate.name);
          if (options.stopOnFirstMismatch) break;
        }
        continue;
      }

      // Both succeeded - verify structural deep equality
      // (all divergent throw-states continued above; this guard pins the union)
      if (baselineResult.status !== 'ok' || candidateResult.status !== 'ok') {
        continue;
      }
      const expectedVal = baselineResult.value;
      const actualVal = candidateResult.value;

      const diffResult = diff(expectedVal, actualVal, diffOpts);
      if (!diffResult.equal) {
        // Differential equivalence failure
        let shrunkInput: any[] | undefined = undefined;

        if (options.shrink && options.generators && options.generators.length === input.length) {
          try {
            shrunkInput = await shrinkFailingInput(
              input,
              options.generators,
              async (testArgs) => {
                const bRes = await executeWithTimeout(baselineCandidate.fn, testArgs as TArgs, timeoutMs);
                const cRes = await executeWithTimeout(candidate.fn, testArgs as TArgs, timeoutMs);
                if (bRes.status !== cRes.status) return false;
                if (bRes.status === 'ok' && cRes.status === 'ok') {
                  const checkDiff = diff(bRes.value, cRes.value, diffOpts);
                  return checkDiff.equal;
                }
                return true;
              }
            );
          } catch {
            // Shrinking is best-effort
          }
        }

        const reason: DisqualificationReason = {
          kind: 'DIFFERENTIAL_MISMATCH',
          message: `Output differs from baseline '${baselineCandidate.name}'`,
          inputIndex: inputIdx,
          failingInput: input,
          shrunkInput,
          expectedOutput: expectedVal,
          actualOutput: actualVal,
          diffResult,
          executionTimeMs: candidateResult.durationMs,
        };

        disqualifiedMap.set(candidate.name, { name: candidate.name, reason });
        validCandidateNames.delete(candidate.name);
        if (options.stopOnFirstMismatch) break;
        continue;
      }

      // 4. Custom Invariant Predicates
      if (options.invariants && options.invariants.length > 0) {
        for (const rule of options.invariants) {
          try {
            const rulePassed = await rule.assert(actualVal, input, candidate.name);
            if (rulePassed === false) {
              const reason: DisqualificationReason = {
                kind: 'INVARIANT_VIOLATION',
                message: `Failed invariant rule '${rule.name}'`,
                inputIndex: inputIdx,
                failingInput: input,
                actualOutput: actualVal,
                invariantName: rule.name,
                executionTimeMs: candidateResult.durationMs,
              };
              disqualifiedMap.set(candidate.name, { name: candidate.name, reason });
              validCandidateNames.delete(candidate.name);
              break;
            }
          } catch (ruleErr) {
            const reason: DisqualificationReason = {
              kind: 'INVARIANT_VIOLATION',
              message: `Invariant rule '${rule.name}' threw: ${(ruleErr as any)?.message || ruleErr}`,
              inputIndex: inputIdx,
              failingInput: input,
              actualOutput: actualVal,
              invariantName: rule.name,
              executionTimeMs: candidateResult.durationMs,
            };
            disqualifiedMap.set(candidate.name, { name: candidate.name, reason });
            validCandidateNames.delete(candidate.name);
            break;
          }
        }
      }
    }

    if (options.stopOnFirstMismatch && disqualifiedMap.size > 0) {
      break;
    }
  }

  const durationMs = performance.now() - startTime;
  const disqualified = Array.from(disqualifiedMap.values());
  const passed = disqualified.length === 0;

  const report: VerificationReport = {
    passed,
    baselineName: baselineCandidate.name,
    validCandidates: Array.from(validCandidateNames),
    disqualified,
    totalInputsTested: allInputs.length,
    fuzzIterations: generatedInputs.length,
    seed,
    durationMs,
    formattedSummary: '',
  };

  report.formattedSummary = formatVerificationSummary(report, { color: options.color });
  return report;
}

/**
 * Format the verification results into a concise, readable diagnostic summary.
 */
export function formatVerificationSummary(
  report: VerificationReport,
  options: { color?: boolean } = {}
): string {
  const useColor = options.color ?? false;
  const reset = useColor ? '\x1b[0m' : '';
  const bold = useColor ? '\x1b[1m' : '';
  const red = useColor ? '\x1b[31m' : '';
  const green = useColor ? '\x1b[32m' : '';
  const gray = useColor ? '\x1b[90m' : '';

  const sep = '='.repeat(78);
  const lines: string[] = [];

  lines.push(useColor ? `${bold}${sep}${reset}` : sep);
  lines.push(
    useColor
      ? `${bold}[hyper-racer] DIFFERENTIAL INVARIANT VERIFICATION SUMMARY${reset}`
      : '[hyper-racer] DIFFERENTIAL INVARIANT VERIFICATION SUMMARY'
  );
  lines.push(useColor ? `${bold}${sep}${reset}` : sep);

  const statusStr = report.passed
    ? `${green}PASSED - All candidates verified functionally equivalent${reset}`
    : `${red}FAILED - ${report.disqualified.length} candidate(s) DISQUALIFIED${reset}`;

  lines.push(`Status:             ${statusStr}`);
  lines.push(`Baseline:           ${bold}${report.baselineName}${reset}`);
  lines.push(
    `Total Inputs:       ${report.totalInputsTested} (${report.fuzzIterations} fuzzed, seed: ${report.seed})`
  );
  lines.push(`Verification Time:  ${report.durationMs.toFixed(2)}ms`);
  lines.push('');

  lines.push(`${bold}VALID CANDIDATES (APPROVED FOR PERFORMANCE RACE):${reset}`);
  if (report.validCandidates.length === 0) {
    lines.push(`  ${gray}(none - all competitors disqualified)${reset}`);
  } else {
    for (const valid of report.validCandidates) {
      lines.push(`  ${green}✔${reset} ${valid}`);
    }
  }

  if (report.disqualified.length > 0) {
    lines.push('');
    lines.push(`${bold}${red}DISQUALIFIED CANDIDATES (BROKEN OPTIMIZATIONS):${reset}`);
    for (const d of report.disqualified) {
      lines.push(`  ${red}✖${reset} ${bold}${d.name}${reset}`);
      lines.push(`    Kind:     ${d.reason.kind}`);
      lines.push(`    Reason:   ${d.reason.message}`);
      lines.push(`    Vector:   Input #${d.reason.inputIndex}`);
      if (d.reason.diffResult && d.reason.diffResult.diffs.length > 0) {
        const firstDiff = d.reason.diffResult.diffs[0]!;
        lines.push(`    Path:     ${firstDiff.path}`);
        lines.push(`    Details:  ${firstDiff.message}`);
      }
    }
  }

  lines.push(useColor ? `${bold}${sep}${reset}` : sep);
  return lines.join('\n');
}

/**
 * Execute differential verification and throw an InvariantViolationError immediately
 * if any candidate fails equivalence or violates an invariant.
 */
export async function assertInvariants<TArgs extends any[] = any[], TReturn = any>(
  candidatesInput: CandidateInput<TArgs, TReturn>,
  options: VerifyEquivalenceOptions<TArgs, TReturn> = {}
): Promise<VerificationReport> {
  const report = await verifyEquivalence(candidatesInput, {
    ...options,
    stopOnFirstMismatch: true,
  });

  if (!report.passed && report.disqualified.length > 0) {
    const first = report.disqualified[0]!;
    throw new InvariantViolationError({
      candidateName: first.name,
      baselineName: report.baselineName,
      inputIndex: first.reason.inputIndex,
      failingInput: first.reason.failingInput,
      shrunkInput: first.reason.shrunkInput,
      expectedOutput: first.reason.expectedOutput,
      actualOutput: first.reason.actualOutput,
      diffResult: first.reason.diffResult,
      seed: report.seed,
      invariantName: first.reason.invariantName,
      disqualificationKind: first.reason.kind,
      customMessage: undefined,
      color: options.color,
    });
  }

  return report;
}
