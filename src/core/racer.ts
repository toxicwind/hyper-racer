import os from 'node:os';
import {
  CandidateFunction,
  CandidateResult,
  RaceOptions,
  RaceSuiteResult,
  SystemSpecs,
} from '../types.js';
import { HighPrecisionTimer } from './timer.js';
import { StatisticsEngine } from './stats.js';
import { EquivalenceChecker } from './equivalence.js';
import { InputFuzzer } from './fuzzer.js';

export class HyperRacer {
  private timer = new HighPrecisionTimer();

  public getSystemSpecs(): SystemSpecs {
    const isBun = typeof (globalThis as any).Bun !== 'undefined';
    const cpus = os.cpus();
    const cpuModel = cpus.length > 0 ? cpus[0]!.model : 'Unknown Processor';

    return {
      runtime: isBun ? 'bun' : 'node',
      runtimeVersion: isBun ? (globalThis as any).Bun.version : process.version,
      os: `${os.type()} ${os.release()}`,
      arch: os.arch(),
      cpuModel,
      cpuCores: cpus.length,
      memoryTotalBytes: os.totalmem(),
    };
  }

  public async race<TInput = any, TOutput = any>(
    title: string,
    candidates: Record<string, CandidateFunction<TInput, TOutput>>,
    options: RaceOptions<TInput, TOutput> = {},
  ): Promise<RaceSuiteResult> {
    const warmupIterations = options.warmupIterations ?? 200;
    const minIterations = options.minIterations ?? 100;
    const maxTimeMs = options.maxTimeMs ?? 500;
    const checkEquivalence = options.checkEquivalence ?? true;

    let inputs: TInput[] = options.testInputs && options.testInputs.length > 0
      ? options.testInputs
      : (InputFuzzer.generateDiverseInputs(options.fuzzCount ?? 20) as TInput[]);

    if (options.inputGenerator) {
      inputs = Array.from({ length: options.fuzzCount ?? 20 }, (_, i) => options.inputGenerator!(i));
    }

    const candidateNames = Object.keys(candidates);
    if (candidateNames.length === 0) {
      throw new Error('At least one candidate must be provided to race.');
    }

    const candidateOutputs: Record<string, TOutput[]> = {};

    if (checkEquivalence) {
      for (const name of candidateNames) {
        const fn = candidates[name]!;
        const outputs: TOutput[] = [];
        for (const input of inputs) {
          outputs.push(await fn(input));
        }
        candidateOutputs[name] = outputs;
      }
    }

    const baselineName = candidateNames[0]!;
    const baselineOutputs = candidateOutputs[baselineName] || [];

    const rawResults: Array<{ name: string; samples: number[]; equivalencePassed: boolean; equivalenceMsg: string }> = [];

    for (const name of candidateNames) {
      const fn = candidates[name]!;
      await this.timer.forceGC();

      // Warm-up phase
      for (let w = 0; w < warmupIterations; w++) {
        const input = inputs[w % inputs.length]!;
        await fn(input);
      }

      const samples: number[] = [];
      const startTime = this.timer.nowMs();
      let iteration = 0;

      while (true) {
        const input = inputs[iteration % inputs.length]!;
        const startNs = this.timer.nowNs();
        await fn(input);
        const elapsed = this.timer.elapsedNs(startNs);
        samples.push(elapsed);
        iteration++;

        const currentElapsedMs = this.timer.nowMs() - startTime;
        if (iteration >= minIterations && currentElapsedMs >= maxTimeMs) {
          break;
        }
      }

      let eqStatus = { passed: true, message: 'Skipped equivalence check.' };
      if (checkEquivalence && name !== baselineName) {
        const targetOutputs = candidateOutputs[name]!;
        eqStatus = EquivalenceChecker.verifyCandidates(
          baselineOutputs,
          targetOutputs,
          inputs,
          options.comparator,
        );
      } else if (checkEquivalence && name === baselineName) {
        eqStatus = { passed: true, message: 'Baseline specification candidate.' };
      }

      rawResults.push({
        name,
        samples,
        equivalencePassed: eqStatus.passed,
        equivalenceMsg: eqStatus.message || '',
      });
    }

    const evaluated = rawResults.map(item => {
      const stats = StatisticsEngine.compute(item.samples);
      return {
        name: item.name,
        stats,
        equivalencePassed: item.equivalencePassed,
        equivalenceMsg: item.equivalenceMsg,
      };
    });

    evaluated.sort((a, b) => b.stats.opsPerSec - a.stats.opsPerSec);

    const winnerOps = evaluated[0]!.stats.opsPerSec;
    const slowestOps = evaluated[evaluated.length - 1]!.stats.opsPerSec;

    const candidateResults: CandidateResult[] = evaluated.map((cand, idx) => {
      const speedup = slowestOps > 0 ? cand.stats.opsPerSec / slowestOps : 1;
      const slowdown = cand.stats.opsPerSec > 0 ? winnerOps / cand.stats.opsPerSec : 1;

      return {
        name: cand.name,
        rank: idx + 1,
        stats: cand.stats,
        speedup: Number(speedup.toFixed(2)),
        slowdown: Number(slowdown.toFixed(2)),
        isWinner: idx === 0,
        isSlowest: idx === evaluated.length - 1,
        equivalence: {
          passed: cand.equivalencePassed,
          message: cand.equivalenceMsg,
        },
      };
    });

    return {
      title,
      timestamp: new Date().toISOString(),
      system: this.getSystemSpecs(),
      winner: candidateResults[0]!,
      slowest: candidateResults[candidateResults.length - 1]!,
      candidates: candidateResults,
    };
  }
}

export async function race<TInput = any, TOutput = any>(
  title: string,
  candidates: Record<string, CandidateFunction<TInput, TOutput>>,
  options?: RaceOptions<TInput, TOutput>,
): Promise<RaceSuiteResult> {
  const racer = new HyperRacer();
  return racer.race(title, candidates, options);
}
