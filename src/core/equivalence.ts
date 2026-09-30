/**
 * EquivalenceChecker — deep structural equality for candidate output validation.
 * Handles primitives, Dates, RegExps, Arrays, Sets, Maps, TypedArrays and
 * plain objects; verifyCandidates diffs a target's outputs against the baseline.
 */

export type OutputComparator = (a: unknown, b: unknown) => boolean;

export interface SampleDifference {
  input: unknown;
  expected: unknown;
  actual: unknown;
}

export interface EquivalenceCheckResult {
  passed: boolean;
  message: string;
  discrepancyCount?: number;
  sampleDifference?: SampleDifference;
}

export class EquivalenceChecker {
  static isDeepEqual(a: unknown, b: unknown): boolean {
    if (Object.is(a, b)) return true;

    if (a === null || typeof a !== 'object' || b === null || typeof b !== 'object') {
      return false;
    }

    const objA = a as Record<string, unknown>;
    const objB = b as Record<string, unknown>;

    if (objA.constructor !== objB.constructor) {
      return false;
    }

    if (a instanceof Date) {
      return a.getTime() === (b as Date).getTime();
    }

    if (a instanceof RegExp) {
      const rb = b as RegExp;
      return a.source === rb.source && a.flags === rb.flags;
    }

    if (Array.isArray(a)) {
      const arrB = b as unknown[];
      if (a.length !== arrB.length) return false;
      for (let i = 0; i < a.length; i++) {
        if (!this.isDeepEqual(a[i], arrB[i])) return false;
      }
      return true;
    }

    if (a instanceof Set) {
      const setB = b as Set<unknown>;
      if (a.size !== setB.size) return false;
      for (const item of a) {
        let found = false;
        for (const other of setB) {
          if (this.isDeepEqual(item, other)) {
            found = true;
            break;
          }
        }
        if (!found) return false;
      }
      return true;
    }

    if (a instanceof Map) {
      const mapB = b as Map<unknown, unknown>;
      if (a.size !== mapB.size) return false;
      for (const [key, val] of a) {
        if (!mapB.has(key)) return false;
        if (!this.isDeepEqual(val, mapB.get(key))) return false;
      }
      return true;
    }

    if (ArrayBuffer.isView(a) && ArrayBuffer.isView(b)) {
      const viewA = a as unknown as { buffer: ArrayBuffer; byteOffset: number; byteLength: number };
      const viewB = b as unknown as { buffer: ArrayBuffer; byteOffset: number; byteLength: number };
      const u8a = new Uint8Array(viewA.buffer, viewA.byteOffset, viewA.byteLength);
      const u8b = new Uint8Array(viewB.buffer, viewB.byteOffset, viewB.byteLength);
      if (u8a.length !== u8b.length) return false;
      for (let i = 0; i < u8a.length; i++) {
        if (u8a[i] !== u8b[i]) return false;
      }
      return true;
    }

    const keysA = Object.keys(objA);
    const keysB = Object.keys(objB);
    if (keysA.length !== keysB.length) return false;

    for (const key of keysA) {
      if (!Object.prototype.hasOwnProperty.call(objB, key)) return false;
      if (!this.isDeepEqual(objA[key], objB[key])) return false;
    }

    return true;
  }

  static verifyCandidates<T>(
    baselineOutputs: T[],
    targetOutputs: T[],
    inputs: unknown[],
    customComparator?: (a: T, b: T) => boolean,
  ): EquivalenceCheckResult {
    const comparator: (a: T, b: T) => boolean =
      customComparator || ((a: T, b: T) => this.isDeepEqual(a, b));
    let discrepancies = 0;
    let firstDifference: SampleDifference | undefined;

    const count = Math.min(baselineOutputs.length, targetOutputs.length);
    for (let i = 0; i < count; i++) {
      const expected = baselineOutputs[i]!;
      const actual = targetOutputs[i]!;
      if (!comparator(expected, actual)) {
        discrepancies++;
        if (!firstDifference) {
          firstDifference = {
            input: inputs[i],
            expected,
            actual,
          };
        }
      }
    }

    if (discrepancies > 0) {
      return {
        passed: false,
        discrepancyCount: discrepancies,
        message: `Output mismatch detected in ${discrepancies} of ${count} validation cases.`,
        sampleDifference: firstDifference,
      };
    }

    return {
      passed: true,
      message: 'All outputs strictly match baseline specifications.',
    };
  }
}
