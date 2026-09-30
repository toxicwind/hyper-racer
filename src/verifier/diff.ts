/**
 * @file diff.ts
 * @module hyper-racer/verifier/diff
 * @description High-fidelity structural deep equality and forensic diff generator for Bun and Node.js.
 * Compares candidate outputs across primitives, BigInts, Dates, RegExps, Maps, Sets,
 * TypedArrays, Arrays, circular references, and nested JSON objects.
 */

export type DiffKind =
  | 'TYPE_MISMATCH'
  | 'VALUE_MISMATCH'
  | 'NUMERIC_EPSILON_EXCEEDED'
  | 'MISSING_PROPERTY'
  | 'UNEXPECTED_PROPERTY'
  | 'ARRAY_LENGTH_MISMATCH'
  | 'ARRAY_HOLE_MISMATCH'
  | 'MAP_SIZE_MISMATCH'
  | 'MAP_MISSING_KEY'
  | 'MAP_UNEXPECTED_KEY'
  | 'MAP_VALUE_MISMATCH'
  | 'SET_SIZE_MISMATCH'
  | 'SET_MISSING_ELEMENT'
  | 'SET_UNEXPECTED_ELEMENT'
  | 'TYPED_ARRAY_TYPE_MISMATCH'
  | 'TYPED_ARRAY_LENGTH_MISMATCH'
  | 'TYPED_ARRAY_VALUE_MISMATCH'
  | 'BUFFER_LENGTH_MISMATCH'
  | 'BUFFER_CONTENT_MISMATCH'
  | 'DATE_MISMATCH'
  | 'REGEXP_MISMATCH'
  | 'ERROR_MISMATCH'
  | 'CIRCULAR_REFERENCE_MISMATCH'
  | 'PROTOTYPE_MISMATCH';

export interface DiffEntry {
  path: string;
  kind: DiffKind;
  message: string;
  expected: unknown;
  actual: unknown;
  expectedFormatted: string;
  actualFormatted: string;
}

export interface DiffOptions {
  /**
   * Floating-point tolerance. When specified, numeric differences
   * satisfying Math.abs(a - b) <= epsilon (or relative tolerance) are considered equal.
   */
  epsilon?: number;
  /**
   * If true, distinguishes between +0 and -0. Default is false.
   */
  strictZero?: boolean;
  /**
   * If true, verifies that prototypes/constructors match for non-plain objects. Default is false.
   */
  comparePrototypes?: boolean;
  /**
   * If true, checks that sparse array empty holes are distinct from explicit undefined elements. Default is true.
   */
  checkArrayIndices?: boolean;
  /**
   * If true, ignores Symbol-keyed properties on objects. Default is false.
   */
  ignoreSymbolProperties?: boolean;
  /**
   * Maximum number of diff entries to collect before early termination. Default is 50.
   */
  maxDiffs?: number;
  /**
   * Maximum recursion depth to prevent stack overflow on pathological inputs. Default is 100.
   */
  maxDepth?: number;
  /**
   * Whether to format diff report with ANSI color codes. If omitted, auto-detects TTY.
   */
  color?: boolean;
}

export interface DiffResult {
  equal: boolean;
  diffs: DiffEntry[];
  formattedReport: string;
}

interface TraversalContext {
  options: Required<DiffOptions>;
  diffs: DiffEntry[];
  visitedA: Map<object, string>;
  visitedB: Map<object, string>;
  pairMap: Map<object, object>;
  depth: number;
}

const DEFAULT_OPTIONS: Required<DiffOptions> = {
  epsilon: 0,
  strictZero: false,
  comparePrototypes: false,
  checkArrayIndices: true,
  ignoreSymbolProperties: false,
  maxDiffs: 50,
  maxDepth: 100,
  color: false,
};

/**
 * Checks if a value is a non-null object or function.
 */
function isObject(val: unknown): val is object {
  return (val !== null && typeof val === 'object') || typeof val === 'function';
}

/**
 * Checks if a value is a TypedArray (ArrayBufferView excluding DataView).
 */
function isTypedArray(val: unknown): val is ArrayBufferView {
  return ArrayBuffer.isView(val) && !(val instanceof DataView);
}

/**
 * Determines numeric equality with optional epsilon and strict-zero rules.
 */
function numbersEqual(a: number, b: number, epsilon: number, strictZero: boolean): boolean {
  if (strictZero) {
    if (Object.is(a, b)) return true;
    if (epsilon > 0 && !Number.isNaN(a) && !Number.isNaN(b)) {
      return Math.abs(a - b) <= epsilon;
    }
    return false;
  }

  if (Number.isNaN(a) && Number.isNaN(b)) return true;
  if (a === b) return true; // In JS standard equality, +0 === -0 is true

  if (epsilon > 0 && !Number.isNaN(a) && !Number.isNaN(b)) {
    const absDiff = Math.abs(a - b);
    if (absDiff <= epsilon) return true;
    // Relative tolerance for large magnitude values
    const maxVal = Math.max(1, Math.abs(a), Math.abs(b));
    return absDiff <= epsilon * maxVal;
  }

  return false;
}

/**
 * Format any JavaScript value into a concise, readable string for diff inspection.
 */
export function formatValue(val: unknown, depth = 0, seen = new Set<unknown>()): string {
  if (val === undefined) return 'undefined';
  if (val === null) return 'null';

  const type = typeof val;
  if (type === 'boolean') return String(val);
  if (type === 'number') {
    if (Object.is(val, -0)) return '-0';
    if (Number.isNaN(val)) return 'NaN';
    if (val === Infinity) return 'Infinity';
    if (val === -Infinity) return '-Infinity';
    return String(val);
  }
  if (type === 'bigint') return `${val}n`;
  if (typeof val === 'string') {
    if (val.length <= 80) return JSON.stringify(val);
    return `${JSON.stringify(val.slice(0, 70))}... (${val.length} chars)`;
  }
  if (type === 'symbol') return val.toString();
  if (type === 'function') return `[Function: ${(val as Function).name || 'anonymous'}]`;

  if (isObject(val)) {
    if (seen.has(val)) return '[Circular]';
    seen.add(val);

    if (val instanceof Date) {
      return Number.isNaN(val.getTime()) ? 'Date(Invalid Date)' : `Date(${val.toISOString()})`;
    }
    if (val instanceof RegExp) return val.toString();
    if (val instanceof Error) return `[${val.name}: ${val.message}]`;

    if (val instanceof Set) {
      if (val.size === 0) return 'Set(0) []';
      if (depth >= 2) return `Set(${val.size}) [...]`;
      const items: string[] = [];
      let count = 0;
      for (const item of val) {
        if (++count > 5) {
          items.push(`... +${val.size - 5} more`);
          break;
        }
        items.push(formatValue(item, depth + 1, seen));
      }
      return `Set(${val.size}) [ ${items.join(', ')} ]`;
    }

    if (val instanceof Map) {
      if (val.size === 0) return 'Map(0) {}';
      if (depth >= 2) return `Map(${val.size}) {...}`;
      const entries: string[] = [];
      let count = 0;
      for (const [k, v] of val) {
        if (++count > 5) {
          entries.push(`... +${val.size - 5} more`);
          break;
        }
        entries.push(`${formatValue(k, depth + 1, seen)} => ${formatValue(v, depth + 1, seen)}`);
      }
      return `Map(${val.size}) { ${entries.join(', ')} }`;
    }

    if (isTypedArray(val)) {
      const ctorName = val.constructor.name;
      const len = (val as any).length;
      if (len === 0) return `${ctorName}(0) []`;
      const preview = Array.from((val as any).slice(0, 8)).join(', ');
      return `${ctorName}(${len}) [ ${preview}${len > 8 ? `, ... +${len - 8} more` : ''} ]`;
    }

    if (val instanceof ArrayBuffer) {
      return `ArrayBuffer(${val.byteLength})`;
    }
    if (val instanceof DataView) {
      return `DataView(${val.byteLength}, offset: ${val.byteOffset})`;
    }

    if (Array.isArray(val)) {
      if (val.length === 0) return '[]';
      if (depth >= 3) return `Array(${val.length}) [...]`;
      const items: string[] = [];
      const limit = Math.min(val.length, 6);
      for (let i = 0; i < limit; i++) {
        if (i in val) {
          items.push(formatValue(val[i], depth + 1, seen));
        } else {
          items.push('<empty>');
        }
      }
      if (val.length > 6) items.push(`... +${val.length - 6} more`);
      return `[ ${items.join(', ')} ]`;
    }

    // Plain or generic object
    const keys = Object.keys(val);
    const symbols = Object.getOwnPropertySymbols(val);
    const totalKeys = keys.length + symbols.length;

    if (totalKeys === 0) return '{}';
    if (depth >= 3) return `{ ... (${totalKeys} keys) }`;

    const props: string[] = [];
    let count = 0;

    for (const key of keys) {
      if (++count > 6) {
        props.push(`... +${totalKeys - 6} more`);
        break;
      }
      props.push(`${key}: ${formatValue((val as any)[key], depth + 1, seen)}`);
    }

    if (count <= 6) {
      for (const sym of symbols) {
        if (++count > 6) {
          props.push(`... +${totalKeys - 6} more`);
          break;
        }
        props.push(`${sym.toString()}: ${formatValue((val as any)[sym], depth + 1, seen)}`);
      }
    }

    return `{ ${props.join(', ')} }`;
  }

  return String(val);
}

/**
 * Record a detected difference entry.
 */
function recordDiff(
  ctx: TraversalContext,
  path: string,
  kind: DiffKind,
  message: string,
  expected: unknown,
  actual: unknown
): void {
  if (ctx.diffs.length >= ctx.options.maxDiffs) return;

  ctx.diffs.push({
    path,
    kind,
    message,
    expected,
    actual,
    expectedFormatted: formatValue(expected),
    actualFormatted: formatValue(actual),
  });
}

/**
 * Recursive structural deep comparison engine.
 */
function compareInternal(
  expected: unknown,
  actual: unknown,
  path: string,
  ctx: TraversalContext
): boolean {
  if (ctx.diffs.length >= ctx.options.maxDiffs) return false;

  // Exact reference equality
  if (expected === actual) {
    if (ctx.options.strictZero && typeof expected === 'number') {
      if (Object.is(expected, 0) && Object.is(actual, -0)) {
        recordDiff(ctx, path, 'VALUE_MISMATCH', 'Signed zero mismatch: expected +0 but received -0', expected, actual);
        return false;
      }
      if (Object.is(expected, -0) && Object.is(actual, 0)) {
        recordDiff(ctx, path, 'VALUE_MISMATCH', 'Signed zero mismatch: expected -0 but received +0', expected, actual);
        return false;
      }
    }
    return true;
  }

  // Type mismatch
  const typeE = typeof expected;
  const typeA = typeof actual;
  if (typeE !== typeA) {
    recordDiff(
      ctx,
      path,
      'TYPE_MISMATCH',
      `Type mismatch: expected '${typeE}' but received '${typeA}'`,
      expected,
      actual
    );
    return false;
  }

  // Primitive comparisons
  if (typeE === 'number') {
    const numE = expected as number;
    const numA = actual as number;
    if (numbersEqual(numE, numA, ctx.options.epsilon, ctx.options.strictZero)) {
      return true;
    }
    if (ctx.options.epsilon > 0 && !Number.isNaN(numE) && !Number.isNaN(numA)) {
      const diffVal = Math.abs(numE - numA);
      recordDiff(
        ctx,
        path,
        'NUMERIC_EPSILON_EXCEEDED',
        `Numeric difference |${numE} - ${numA}| = ${diffVal} exceeds epsilon tolerance ${ctx.options.epsilon}`,
        expected,
        actual
      );
    } else {
      recordDiff(
        ctx,
        path,
        'VALUE_MISMATCH',
        `Number mismatch: expected ${formatValue(expected)} but received ${formatValue(actual)}`,
        expected,
        actual
      );
    }
    return false;
  }

  if (typeE === 'bigint') {
    if (expected !== actual) {
      recordDiff(
        ctx,
        path,
        'VALUE_MISMATCH',
        `BigInt mismatch: expected ${expected}n but received ${actual}n`,
        expected,
        actual
      );
      return false;
    }
    return true;
  }

  if (typeE === 'string' || typeE === 'boolean') {
    if (expected !== actual) {
      recordDiff(
        ctx,
        path,
        'VALUE_MISMATCH',
        `Value mismatch: expected ${formatValue(expected)} but received ${formatValue(actual)}`,
        expected,
        actual
      );
      return false;
    }
    return true;
  }

  if (typeE === 'symbol') {
    const symE = expected as symbol;
    const symA = actual as symbol;
    if (symE.description !== symA.description) {
      recordDiff(
        ctx,
        path,
        'VALUE_MISMATCH',
        `Symbol description mismatch: expected '${symE.description}' but received '${symA.description}'`,
        expected,
        actual
      );
      return false;
    }
    return true;
  }

  // Handle null / undefined
  if (expected === null || actual === null || expected === undefined || actual === undefined) {
    if (expected !== actual) {
      recordDiff(
        ctx,
        path,
        'VALUE_MISMATCH',
        `Value mismatch: expected ${formatValue(expected)} but received ${formatValue(actual)}`,
        expected,
        actual
      );
      return false;
    }
    return true;
  }

  // Both are non-null objects
  const objE = expected as object;
  const objA = actual as object;

  // Max depth guard
  if (ctx.depth >= ctx.options.maxDepth) {
    return true;
  }

  // Circular reference and graph isomorphism handling
  const seenPathE = ctx.visitedA.get(objE);
  const seenPathA = ctx.visitedB.get(objA);

  if (seenPathE !== undefined || seenPathA !== undefined) {
    if (seenPathE !== undefined && seenPathA !== undefined) {
      // Both are circular: check if they were mutually paired when first visited
      if (ctx.pairMap.get(objE) === objA) {
        return true; // Isomorphic cycle match
      }
      recordDiff(
        ctx,
        path,
        'CIRCULAR_REFERENCE_MISMATCH',
        `Circular reference discrepancy: expected circular loop to '${seenPathE}', but actual loops to '${seenPathA}'`,
        expected,
        actual
      );
      return false;
    }

    if (seenPathE !== undefined) {
      recordDiff(
        ctx,
        path,
        'CIRCULAR_REFERENCE_MISMATCH',
        `Circular reference discrepancy: expected circular loop to '${seenPathE}', but actual is non-circular`,
        expected,
        actual
      );
      return false;
    } else {
      recordDiff(
        ctx,
        path,
        'CIRCULAR_REFERENCE_MISMATCH',
        `Circular reference discrepancy: expected non-circular value, but actual loops circularly to '${seenPathA}'`,
        expected,
        actual
      );
      return false;
    }
  }

  // Register current objects in cycle map
  ctx.visitedA.set(objE, path);
  ctx.visitedB.set(objA, path);
  ctx.pairMap.set(objE, objA);
  ctx.depth++;

  let result = true;

  try {
    // 1. Dates
    if (objE instanceof Date && objA instanceof Date) {
      const timeE = objE.getTime();
      const timeA = objA.getTime();
      const nanE = Number.isNaN(timeE);
      const nanA = Number.isNaN(timeA);

      if (nanE && nanA) return true;
      if (timeE !== timeA) {
        recordDiff(
          ctx,
          path,
          'DATE_MISMATCH',
          `Date mismatch: expected ${formatValue(objE)} but received ${formatValue(objA)}`,
          expected,
          actual
        );
        return false;
      }
      return true;
    }

    // 2. RegExps
    if (objE instanceof RegExp && objA instanceof RegExp) {
      if (objE.source !== objA.source || objE.flags !== objA.flags) {
        recordDiff(
          ctx,
          path,
          'REGEXP_MISMATCH',
          `RegExp mismatch: expected ${objE.toString()} but received ${objA.toString()}`,
          expected,
          actual
        );
        return false;
      }
      return true;
    }

    // 3. Errors
    if (objE instanceof Error && objA instanceof Error) {
      if (objE.name !== objA.name || objE.message !== objA.message) {
        recordDiff(
          ctx,
          path,
          'ERROR_MISMATCH',
          `Error mismatch: expected [${objE.name}: ${objE.message}] but received [${objA.name}: ${objA.message}]`,
          expected,
          actual
        );
        return false;
      }
      return true;
    }

    // 4. ArrayBuffers
    if (objE instanceof ArrayBuffer && objA instanceof ArrayBuffer) {
      if (objE.byteLength !== objA.byteLength) {
        recordDiff(
          ctx,
          path,
          'BUFFER_LENGTH_MISMATCH',
          `ArrayBuffer byteLength mismatch: expected ${objE.byteLength} but received ${objA.byteLength}`,
          expected,
          actual
        );
        return false;
      }
      const viewE = new Uint8Array(objE);
      const viewA = new Uint8Array(objA);
      for (let i = 0; i < viewE.length; i++) {
        if (viewE[i] !== viewA[i]) {
          recordDiff(
            ctx,
            `${path}[${i}]`,
            'BUFFER_CONTENT_MISMATCH',
            `ArrayBuffer byte at index ${i} differs: expected 0x${viewE[i]!.toString(16)} but received 0x${viewA[i]!.toString(16)}`,
            viewE[i],
            viewA[i]
          );
          return false;
        }
      }
      return true;
    }

    // 5. DataViews
    if (objE instanceof DataView && objA instanceof DataView) {
      if (objE.byteLength !== objA.byteLength) {
        recordDiff(
          ctx,
          path,
          'BUFFER_LENGTH_MISMATCH',
          `DataView byteLength mismatch: expected ${objE.byteLength} but received ${objA.byteLength}`,
          expected,
          actual
        );
        return false;
      }
      for (let i = 0; i < objE.byteLength; i++) {
        const bE = objE.getUint8(i);
        const bA = objA.getUint8(i);
        if (bE !== bA) {
          recordDiff(
            ctx,
            `${path}[${i}]`,
            'BUFFER_CONTENT_MISMATCH',
            `DataView byte at offset ${i} differs: expected 0x${bE.toString(16)} but received 0x${bA.toString(16)}`,
            bE,
            bA
          );
          return false;
        }
      }
      return true;
    }

    // 6. TypedArrays
    const isTaE = isTypedArray(objE);
    const isTaA = isTypedArray(objA);
    if (isTaE || isTaA) {
      if (!isTaE || !isTaA || objE.constructor.name !== objA.constructor.name) {
        recordDiff(
          ctx,
          path,
          'TYPED_ARRAY_TYPE_MISMATCH',
          `TypedArray constructor mismatch: expected ${(objE as any).constructor?.name} but received ${(objA as any).constructor?.name}`,
          expected,
          actual
        );
        return false;
      }

      const arrE = objE as any;
      const arrA = objA as any;
      if (arrE.length !== arrA.length) {
        recordDiff(
          ctx,
          path,
          'TYPED_ARRAY_LENGTH_MISMATCH',
          `${arrE.constructor.name} length mismatch: expected ${arrE.length} but received ${arrA.length}`,
          arrE.length,
          arrA.length
        );
        return false;
      }

      const isFloat = objE instanceof Float32Array || objE instanceof Float64Array;
      for (let i = 0; i < arrE.length; i++) {
        const valE = arrE[i];
        const valA = arrA[i];
        const elemEqual = isFloat
          ? numbersEqual(valE, valA, ctx.options.epsilon, ctx.options.strictZero)
          : valE === valA;

        if (!elemEqual) {
          recordDiff(
            ctx,
            `${path}[${i}]`,
            'TYPED_ARRAY_VALUE_MISMATCH',
            `${arrE.constructor.name} element at [${i}] mismatch: expected ${formatValue(valE)} but received ${formatValue(valA)}`,
            valE,
            valA
          );
          result = false;
          if (ctx.diffs.length >= ctx.options.maxDiffs) return false;
        }
      }
      return result;
    }

    // 7. Standard Arrays
    const isArrE = Array.isArray(objE);
    const isArrA = Array.isArray(objA);
    if (isArrE || isArrA) {
      if (!isArrE || !isArrA) {
        recordDiff(
          ctx,
          path,
          'TYPE_MISMATCH',
          `Type mismatch: expected ${isArrE ? 'Array' : typeof objE} but received ${isArrA ? 'Array' : typeof objA}`,
          expected,
          actual
        );
        return false;
      }

      const arrE = objE as unknown[];
      const arrA = objA as unknown[];

      if (arrE.length !== arrA.length) {
        recordDiff(
          ctx,
          path,
          'ARRAY_LENGTH_MISMATCH',
          `Array length mismatch: expected length ${arrE.length} but received ${arrA.length}`,
          arrE.length,
          arrA.length
        );
        result = false;
      }

      const maxLen = Math.max(arrE.length, arrA.length);
      for (let i = 0; i < maxLen; i++) {
        if (ctx.diffs.length >= ctx.options.maxDiffs) break;

        const inE = i in arrE;
        const inA = i in arrA;

        if (ctx.options.checkArrayIndices && inE !== inA) {
          recordDiff(
            ctx,
            `${path}[${i}]`,
            'ARRAY_HOLE_MISMATCH',
            `Sparse array slot mismatch: index ${i} is ${inE ? 'present' : '<empty hole>'} in expected, but ${inA ? 'present' : '<empty hole>'} in actual`,
            inE ? arrE[i] : '<empty hole>',
            inA ? arrA[i] : '<empty hole>'
          );
          result = false;
        } else if (inE && inA) {
          const itemRes = compareInternal(arrE[i], arrA[i], `${path}[${i}]`, ctx);
          if (!itemRes) result = false;
        }
      }
      return result;
    }

    // 8. Sets
    if (objE instanceof Set && objA instanceof Set) {
      if (objE.size !== objA.size) {
        recordDiff(
          ctx,
          path,
          'SET_SIZE_MISMATCH',
          `Set size mismatch: expected size ${objE.size} but received ${objA.size}`,
          objE.size,
          objA.size
        );
        result = false;
      }

      const actualItems = Array.from(objA);
      const matchedActual = new Set<number>();

      for (const itemE of objE) {
        if (ctx.diffs.length >= ctx.options.maxDiffs) break;
        let found = false;

        for (let j = 0; j < actualItems.length; j++) {
          if (matchedActual.has(j)) continue;
          if (deepEqual(itemE, actualItems[j], ctx.options)) {
            matchedActual.add(j);
            found = true;
            break;
          }
        }

        if (!found) {
          recordDiff(
            ctx,
            `${path}`,
            'SET_MISSING_ELEMENT',
            `Set missing expected element: ${formatValue(itemE)}`,
            itemE,
            undefined
          );
          result = false;
        }
      }

      for (let j = 0; j < actualItems.length; j++) {
        if (ctx.diffs.length >= ctx.options.maxDiffs) break;
        if (!matchedActual.has(j)) {
          recordDiff(
            ctx,
            `${path}`,
            'SET_UNEXPECTED_ELEMENT',
            `Set contains unexpected element: ${formatValue(actualItems[j])}`,
            undefined,
            actualItems[j]
          );
          result = false;
        }
      }
      return result;
    }

    // 9. Maps
    if (objE instanceof Map && objA instanceof Map) {
      if (objE.size !== objA.size) {
        recordDiff(
          ctx,
          path,
          'MAP_SIZE_MISMATCH',
          `Map size mismatch: expected size ${objE.size} but received ${objA.size}`,
          objE.size,
          objA.size
        );
        result = false;
      }

      const actualEntries = Array.from(objA.entries());
      const matchedActual = new Set<number>();

      for (const [keyE, valE] of objE.entries()) {
        if (ctx.diffs.length >= ctx.options.maxDiffs) break;
        let matchIdx = -1;

        for (let j = 0; j < actualEntries.length; j++) {
          if (matchedActual.has(j)) continue;
          const entryA = actualEntries[j];
          if (entryA === undefined) continue;
          const [keyA] = entryA;
          if (deepEqual(keyE, keyA, ctx.options)) {
            matchIdx = j;
            break;
          }
        }

        const keyStr = formatValue(keyE);
        if (matchIdx === -1) {
          recordDiff(
            ctx,
            `${path}.get(${keyStr})`,
            'MAP_MISSING_KEY',
            `Map is missing expected key: ${keyStr}`,
            valE,
            undefined
          );
          result = false;
        } else {
          matchedActual.add(matchIdx);
          const [, valA] = actualEntries[matchIdx]!; // matchIdx >= 0 by construction above
          const valRes = compareInternal(valE, valA, `${path}.get(${keyStr})`, ctx);
          if (!valRes) result = false;
        }
      }

      for (let j = 0; j < actualEntries.length; j++) {
        if (ctx.diffs.length >= ctx.options.maxDiffs) break;
        if (!matchedActual.has(j)) {
          const unexpectedEntry = actualEntries[j];
          if (unexpectedEntry === undefined) continue;
          const [keyA, valA] = unexpectedEntry;
          const keyStr = formatValue(keyA);
          recordDiff(
            ctx,
            `${path}.get(${keyStr})`,
            'MAP_UNEXPECTED_KEY',
            `Map contains unexpected key: ${keyStr}`,
            undefined,
            valA
          );
          result = false;
        }
      }
      return result;
    }

    // 10. Prototype validation
    if (ctx.options.comparePrototypes) {
      const protoE = Object.getPrototypeOf(objE);
      const protoA = Object.getPrototypeOf(objA);
      if (protoE !== protoA) {
        const ctorE = (objE as any).constructor?.name || '<anonymous>';
        const ctorA = (objA as any).constructor?.name || '<anonymous>';
        recordDiff(
          ctx,
          path,
          'PROTOTYPE_MISMATCH',
          `Prototype mismatch: expected instance of ${ctorE}, but received ${ctorA}`,
          ctorE,
          ctorA
        );
        result = false;
      }
    }

    // 11. Plain and generic objects
    const keysE: (string | symbol)[] = Object.keys(objE);
    const keysA: (string | symbol)[] = Object.keys(objA);

    if (!ctx.options.ignoreSymbolProperties) {
      keysE.push(...Object.getOwnPropertySymbols(objE));
      keysA.push(...Object.getOwnPropertySymbols(objA));
    }

    const setKeysA = new Set(keysA);
    const setKeysE = new Set(keysE);

    // Missing keys
    for (const key of keysE) {
      if (ctx.diffs.length >= ctx.options.maxDiffs) break;
      if (!setKeysA.has(key)) {
        const keyRepr = typeof key === 'symbol' ? key.toString() : key;
        recordDiff(
          ctx,
          `${path}.${keyRepr}`,
          'MISSING_PROPERTY',
          `Missing expected property '${keyRepr}'`,
          (objE as any)[key],
          undefined
        );
        result = false;
      }
    }

    // Unexpected keys
    for (const key of keysA) {
      if (ctx.diffs.length >= ctx.options.maxDiffs) break;
      if (!setKeysE.has(key)) {
        const keyRepr = typeof key === 'symbol' ? key.toString() : key;
        recordDiff(
          ctx,
          `${path}.${keyRepr}`,
          'UNEXPECTED_PROPERTY',
          `Unexpected property '${keyRepr}' found on actual object`,
          undefined,
          (objA as any)[key]
        );
        result = false;
      }
    }

    // Common keys
    for (const key of keysE) {
      if (ctx.diffs.length >= ctx.options.maxDiffs) break;
      if (setKeysA.has(key)) {
        const keyRepr = typeof key === 'symbol' ? key.toString() : key;
        const propRes = compareInternal(
          (objE as any)[key],
          (objA as any)[key],
          `${path}.${keyRepr}`,
          ctx
        );
        if (!propRes) result = false;
      }
    }

    return result;
  } finally {
    ctx.depth--;
  }
}

/**
 * Perform high-fidelity structural deep equality check between two values.
 */
export function deepEqual(expected: unknown, actual: unknown, options: DiffOptions = {}): boolean {
  const mergedOptions: Required<DiffOptions> = {
    ...DEFAULT_OPTIONS,
    ...options,
    maxDiffs: 1, // Exit on first diff for speed
  };

  const ctx: TraversalContext = {
    options: mergedOptions,
    diffs: [],
    visitedA: new Map(),
    visitedB: new Map(),
    pairMap: new Map(),
    depth: 0,
  };

  return compareInternal(expected, actual, 'root', ctx) && ctx.diffs.length === 0;
}

/**
 * Generate structural differences and a readable forensic diff report.
 */
export function diff(expected: unknown, actual: unknown, options: DiffOptions = {}): DiffResult {
  const mergedOptions: Required<DiffOptions> = {
    ...DEFAULT_OPTIONS,
    ...options,
  };

  const ctx: TraversalContext = {
    options: mergedOptions,
    diffs: [],
    visitedA: new Map(),
    visitedB: new Map(),
    pairMap: new Map(),
    depth: 0,
  };

  compareInternal(expected, actual, 'root', ctx);
  const equal = ctx.diffs.length === 0;

  const result: DiffResult = {
    equal,
    diffs: ctx.diffs,
    formattedReport: '',
  };

  result.formattedReport = formatDiffReport(result, { color: mergedOptions.color });
  return result;
}

/**
 * Format a DiffResult into an intuitive, colorized or plain-text diagnostic report.
 */
export function formatDiffReport(
  diffResult: DiffResult,
  options: { color?: boolean; maxEntries?: number } = {}
): string {
  const useColor = options.color ?? false;
  const maxEntries = options.maxEntries ?? 25;

  const reset = useColor ? '\x1b[0m' : '';
  const bold = useColor ? '\x1b[1m' : '';
  const red = useColor ? '\x1b[31m' : '';
  const green = useColor ? '\x1b[32m' : '';
  const yellow = useColor ? '\x1b[33m' : '';
  const cyan = useColor ? '\x1b[36m' : '';
  const gray = useColor ? '\x1b[90m' : '';

  if (diffResult.equal || diffResult.diffs.length === 0) {
    return `${green}✔ [hyper-racer] Values are structurally identical.${reset}`;
  }

  const lines: string[] = [];
  const count = diffResult.diffs.length;
  const header = `[hyper-racer] FORENSIC STRUCTURAL DIFF: ${count} difference(s) detected`;
  const sep = '='.repeat(78);

  lines.push(useColor ? `${bold}${red}${sep}${reset}` : sep);
  lines.push(useColor ? `${bold}${red}${header}${reset}` : header);
  lines.push(useColor ? `${bold}${red}${sep}${reset}` : sep);

  const displayed = diffResult.diffs.slice(0, maxEntries);

  displayed.forEach((d, idx) => {
    lines.push('');
    lines.push(`${bold}Difference #${idx + 1}${reset}:`);
    lines.push(`  ${cyan}Path:${reset}     ${bold}${d.path}${reset}`);
    lines.push(`  ${yellow}Kind:${reset}     ${d.kind}`);
    lines.push(`  ${gray}Details:${reset}  ${d.message}`);
    lines.push(`  ${red}- Expected:${reset} ${d.expectedFormatted}`);
    lines.push(`  ${green}+ Actual:  ${reset} ${d.actualFormatted}`);
  });

  if (count > maxEntries) {
    lines.push('');
    lines.push(
      `${yellow}... and ${count - maxEntries} additional difference(s) truncated.${reset}`
    );
  }

  lines.push('');
  lines.push(useColor ? `${bold}${red}${sep}${reset}` : sep);

  return lines.join('\n');
}
