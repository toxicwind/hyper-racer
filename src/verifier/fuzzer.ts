/**
 * @file fuzzer.ts
 * @module hyper-racer/verifier/fuzzer
 * @description Property-based randomized input fuzzer and edge-case matrix generator for Bun and Node.js.
 * Generates boundary numbers, edge strings, deep nested objects, sparse arrays, and custom schema fixtures.
 */

/**
 * 32-bit Mulberry32 deterministic pseudo-random number generator.
 * Provides high-quality, reproducible randomness for property-based fuzzing.
 */
export class Prng {
  private state: number;

  constructor(public readonly seed: number = (Date.now() ^ (Math.random() * 0x100000000)) >>> 0) {
    this.state = seed >>> 0;
  }

  /**
   * Generates a pseudo-random floating point number in [0, 1).
   */
  next(): number {
    let t = (this.state += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /**
   * Generates a random integer between min and max inclusive.
   */
  nextInt(min: number, max: number): number {
    if (min > max) [min, max] = [max, min];
    return Math.floor(this.next() * (max - min + 1)) + min;
  }

  /**
   * Generates a random float between min and max.
   */
  nextFloat(min: number, max: number): number {
    if (min > max) [min, max] = [max, min];
    return this.next() * (max - min) + min;
  }

  /**
   * Generates a boolean with given probability of true.
   */
  nextBoolean(trueProbability = 0.5): boolean {
    return this.next() < trueProbability;
  }

  /**
   * Generates a random BigInt within [min, max] inclusive.
   */
  nextBigInt(min: bigint, max: bigint): bigint {
    if (min > max) [min, max] = [max, min];
    const range = max - min + 1n;
    const bits = range.toString(2).length;
    const bytes = Math.ceil(bits / 8);
    let hex = '';
    for (let i = 0; i < bytes; i++) {
      const byte = this.nextInt(0, 255);
      hex += byte.toString(16).padStart(2, '0');
    }
    const randBig = BigInt('0x' + (hex || '0'));
    return min + (randBig % range);
  }

  /**
   * Randomly picks one item from an array.
   */
  pick<T>(items: readonly T[]): T {
    if (items.length === 0) throw new Error('Cannot pick from empty array');
    return items[this.nextInt(0, items.length - 1)]!;
  }

  /**
   * Randomly samples up to `count` distinct items from an array.
   */
  sample<T>(items: readonly T[], count: number): T[] {
    const copy = [...items];
    this.shuffle(copy);
    return copy.slice(0, Math.min(count, copy.length));
  }

  /**
   * In-place Fisher-Yates shuffle.
   */
  shuffle<T>(array: T[]): T[] {
    for (let i = array.length - 1; i > 0; i--) {
      const j = this.nextInt(0, i);
      const tmp = array[i]!;
      array[i] = array[j]!;
      array[j] = tmp;
    }
    return array;
  }
}

/**
 * Curated boundary numbers containing precision limits, sign anomalies,
 * subnormals, infinities, and floating-point traps.
 */
export const BOUNDARY_NUMBERS: readonly number[] = Object.freeze([
  0,
  -0,
  1,
  -1,
  2,
  -2,
  0.5,
  -0.5,
  Number.MIN_VALUE, // 5e-324, smallest positive subnormal
  -Number.MIN_VALUE,
  Number.EPSILON,
  -Number.EPSILON,
  Number.MAX_SAFE_INTEGER, // 9007199254740991
  -Number.MAX_SAFE_INTEGER,
  Number.MIN_SAFE_INTEGER,
  Number.MAX_VALUE, // 1.7976931348623157e+308
  -Number.MAX_VALUE,
  Infinity,
  -Infinity,
  NaN,
  0.1 + 0.2, // 0.30000000000000004
  Math.PI,
  Math.E,
  Math.SQRT2,
  1e-15,
  1e15,
  2147483647, // INT32_MAX
  -2147483648, // INT32_MIN
  4294967295, // UINT32_MAX
  65535, // UINT16_MAX
  255, // UINT8_MAX
]);

/**
 * Curated boundary strings containing empty, whitespace variants, multi-byte unicode,
 * emojis, ZWJ sequences, zalgo, SQL/regex/shell meta-characters, control characters, and injections.
 */
export const BOUNDARY_STRINGS: readonly string[] = Object.freeze([
  // 1. Empty & Whitespace variations
  '',
  ' ',
  '   ',
  '\t',
  '\n',
  '\r',
  '\r\n',
  '\t\r\n ',
  '\u00A0', // Non-breaking space
  '\u200B', // Zero-width space
  '\uFEFF', // Byte order mark (BOM)
  '\u202E', // Right-to-Left Override

  // 2. Control & Terminal characters
  '\x00', // NULL byte
  '\x01\x02\x03\x04\x05',
  '\x1b[31;1mANSI\x1b[0m',
  '\x7F', // DEL

  // 3. String representations of primitives
  '0',
  '-0',
  '123',
  '-456',
  'NaN',
  'Infinity',
  '-Infinity',
  'null',
  'undefined',
  'true',
  'false',
  '[object Object]',
  '{"a":1}',

  // 4. Multilingual & International scripts
  'Hello World',
  'こんにちは世界',
  '你好世界',
  'مرحبا بالعالم',
  'שָׁלוֹם עוֹלָם',
  'Привет, мир',
  'Γειά σου Κόσμε',
  'café',
  'cafe\u0301', // Combining accent e + acute
  'Z\u0362\u0357\u0333a\u0342\u0316l\u0337\u035cg\u0357\u0323o', // Zalgo text

  // 5. Emojis, Modifiers, Flags, and ZWJ Sequences
  '🔥',
  '🚀',
  '👍',
  '👍🏽', // Fitzpatrick modifier skin tone
  '👨‍👩‍👧‍👦', // Complex family ZWJ sequence
  '🏳️‍🌈', // Rainbow flag sequence
  '🇺🇸', // Regional indicator flag
  '𝕳𝖊𝖑𝖑𝖔', // Mathematical bold gothic alphanumeric symbols

  // 6. Security Injections & Shell/SQL/Regex Meta-characters
  "' OR '1'='1",
  "'; DROP TABLE users; --",
  '" OR ""="',
  '<script>alert(1)</script>',
  '<img src=x onerror=alert(1)>',
  'javascript:void(0)',
  '^$()*+?.[\\]{|}/', // Regex meta
  '(a+)+$', // Catastrophic backtracking pattern
  '; rm -rf /',
  '$(whoami)',
  '`id`',
  '& | > < ;',
  '../',
  '..\\..\\',
  '/etc/passwd',
  'C:\\Windows\\System32',

  // 7. Repetitive and length boundaries
  'a'.repeat(256),
  '⚡'.repeat(128),
]);

/**
 * Curated boundary BigInts for 64-bit and 128-bit arithmetic edge tests.
 */
export const BOUNDARY_BIGINTS: readonly bigint[] = Object.freeze([
  0n,
  -0n,
  1n,
  -1n,
  2n,
  -2n,
  BigInt(Number.MAX_SAFE_INTEGER),
  BigInt(Number.MAX_SAFE_INTEGER) + 1n,
  BigInt(Number.MIN_SAFE_INTEGER),
  BigInt(Number.MIN_SAFE_INTEGER) - 1n,
  2n ** 31n - 1n,
  2n ** 31n,
  2n ** 32n - 1n,
  2n ** 63n - 1n,
  2n ** 63n,
  2n ** 64n - 1n,
  2n ** 128n - 1n,
  -(2n ** 128n - 1n),
  10n ** 40n,
]);

/**
 * Context passed to generators during fuzz matrix creation.
 */
export interface FuzzContext {
  prng: Prng;
  depth: number;
  maxDepth: number;
  isBoundaryPhase: boolean;
}

/**
 * Core interface for composable property-based generators.
 */
export interface Generator<T> {
  generate(ctx: FuzzContext): T;
  shrink?(value: T): T[];
  boundaries?(): readonly T[];
}

export interface IntegerOptions {
  min?: number;
  max?: number;
  includeBoundaries?: boolean;
}

export interface FloatOptions {
  min?: number;
  max?: number;
  allowNaN?: boolean;
  allowInfinity?: boolean;
  includeBoundaries?: boolean;
}

export interface StringOptions {
  minLength?: number;
  maxLength?: number;
  charset?: 'alphanumeric' | 'ascii' | 'unicode' | 'all';
  includeBoundaries?: boolean;
}

export interface BigIntOptions {
  min?: bigint;
  max?: bigint;
  includeBoundaries?: boolean;
}

export interface ArrayOptions {
  minLength?: number;
  maxLength?: number;
}

export interface SparseArrayOptions extends ArrayOptions {
  holeProbability?: number;
}

export interface RecordOptions {
  minEntries?: number;
  maxEntries?: number;
}

export interface MapOptions {
  minSize?: number;
  maxSize?: number;
}

export interface SetOptions {
  minSize?: number;
  maxSize?: number;
}

export interface FuzzMatrixOptions {
  /** Total number of test inputs to produce (default 100) */
  iterations?: number;
  /** PRNG seed for deterministic runs (auto-generated if omitted) */
  seed?: number;
  /** Predefined fixture combinations injected at the very start of the matrix */
  predefinedSeeds?: any[][];
  /** Max recursion depth for nested generators (default 5) */
  maxDepth?: number;
}

/**
 * Fluent builder and combinator library for property-based fuzzing.
 */
export const Fuzz = {
  /**
   * Integer generator with boundary injection.
   */
  integer(options: IntegerOptions = {}): Generator<number> {
    const min = options.min ?? -1_000_000;
    const max = options.max ?? 1_000_000;
    const inclBoundaries = options.includeBoundaries ?? true;

    const filteredBoundaries = inclBoundaries
      ? BOUNDARY_NUMBERS.filter((n) => Number.isInteger(n) && n >= min && n <= max)
      : [];

    return {
      generate(ctx: FuzzContext): number {
        if (
          filteredBoundaries.length > 0 &&
          (ctx.isBoundaryPhase || ctx.prng.nextBoolean(0.2))
        ) {
          return ctx.prng.pick(filteredBoundaries);
        }
        return ctx.prng.nextInt(min, max);
      },
      shrink(val: number): number[] {
        if (val === 0) return [];
        const candidates: number[] = [0];
        const half = Math.trunc(val / 2);
        if (half !== 0 && half !== val) candidates.push(half);
        if (val > 0) candidates.push(val - 1);
        if (val < 0) candidates.push(val + 1);
        return candidates;
      },
      boundaries(): readonly number[] {
        return filteredBoundaries;
      },
    };
  },

  /**
   * Floating-point number generator with boundary injection, NaNs, and infinities.
   */
  float(options: FloatOptions = {}): Generator<number> {
    const min = options.min ?? -1e6;
    const max = options.max ?? 1e6;
    const allowNaN = options.allowNaN ?? true;
    const allowInf = options.allowInfinity ?? true;
    const inclBoundaries = options.includeBoundaries ?? true;

    const filteredBoundaries = inclBoundaries
      ? BOUNDARY_NUMBERS.filter((n) => {
          if (Number.isNaN(n)) return allowNaN;
          if (!Number.isFinite(n)) return allowInf;
          return n >= min && n <= max;
        })
      : [];

    return {
      generate(ctx: FuzzContext): number {
        if (
          filteredBoundaries.length > 0 &&
          (ctx.isBoundaryPhase || ctx.prng.nextBoolean(0.25))
        ) {
          return ctx.prng.pick(filteredBoundaries);
        }
        return ctx.prng.nextFloat(min, max);
      },
      shrink(val: number): number[] {
        if (Number.isNaN(val) || !Number.isFinite(val) || val === 0) return [0];
        const res: number[] = [0];
        const half = val / 2;
        if (Math.abs(half) > 1e-9) res.push(half);
        const truncated = Math.trunc(val);
        if (truncated !== val) res.push(truncated);
        return res;
      },
      boundaries(): readonly number[] {
        return filteredBoundaries;
      },
    };
  },

  /**
   * Generalized number generator (integers, floats, and edge boundaries).
   */
  number(options: FloatOptions = {}): Generator<number> {
    const intGen = Fuzz.integer(options);
    const floatGen = Fuzz.float(options);

    return {
      generate(ctx: FuzzContext): number {
        if (ctx.isBoundaryPhase || ctx.prng.nextBoolean(0.5)) {
          return floatGen.generate(ctx);
        }
        return intGen.generate(ctx);
      },
      shrink(val: number): number[] {
        return floatGen.shrink!(val);
      },
    };
  },

  /**
   * String generator with diverse charsets, Unicode, emojis, injections, and empty string.
   */
  string(options: StringOptions = {}): Generator<string> {
    const minLen = options.minLength ?? 0;
    const maxLen = options.maxLength ?? 50;
    const charset = options.charset ?? 'all';
    const inclBoundaries = options.includeBoundaries ?? true;

    const filteredBoundaries = inclBoundaries
      ? BOUNDARY_STRINGS.filter((s) => s.length >= minLen && s.length <= maxLen)
      : [];

    const asciiPool = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 _-./';
    const alphaPool = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
    const unicodePool = 'αβγδε漢字한국어日本語🔥🚀⚡👍🏽👨‍👩‍👧‍👦\u00A0\u200B\x00';

    return {
      generate(ctx: FuzzContext): string {
        if (
          filteredBoundaries.length > 0 &&
          (ctx.isBoundaryPhase || ctx.prng.nextBoolean(0.3))
        ) {
          return ctx.prng.pick(filteredBoundaries);
        }

        const len = ctx.prng.nextInt(minLen, maxLen);
        if (len === 0) return '';

        let pool = asciiPool;
        if (charset === 'alphanumeric') pool = alphaPool;
        else if (charset === 'unicode') pool = unicodePool;
        else if (charset === 'all') pool = asciiPool + unicodePool;

        let out = '';
        for (let i = 0; i < len; i++) {
          out += ctx.prng.pick(pool.split(''));
        }
        return out;
      },
      shrink(val: string): string[] {
        if (val.length === 0) return [];
        const candidates: string[] = [''];
        if (val.length > 1) {
          const half = Math.floor(val.length / 2);
          candidates.push(val.slice(0, half));
          candidates.push(val.slice(1));
          candidates.push(val.slice(0, -1));
        }
        return candidates;
      },
      boundaries(): readonly string[] {
        return filteredBoundaries;
      },
    };
  },

  /**
   * Boolean generator.
   */
  boolean(): Generator<boolean> {
    return {
      generate(ctx: FuzzContext): boolean {
        return ctx.prng.nextBoolean();
      },
      shrink(val: boolean): boolean[] {
        return val ? [false] : [];
      },
      boundaries(): readonly boolean[] {
        return [false, true];
      },
    };
  },

  /**
   * BigInt generator with boundary limits.
   */
  bigint(options: BigIntOptions = {}): Generator<bigint> {
    const min = options.min ?? -(2n ** 63n);
    const max = options.max ?? 2n ** 63n - 1n;
    const inclBoundaries = options.includeBoundaries ?? true;

    const filteredBoundaries = inclBoundaries
      ? BOUNDARY_BIGINTS.filter((b) => b >= min && b <= max)
      : [];

    return {
      generate(ctx: FuzzContext): bigint {
        if (
          filteredBoundaries.length > 0 &&
          (ctx.isBoundaryPhase || ctx.prng.nextBoolean(0.25))
        ) {
          return ctx.prng.pick(filteredBoundaries);
        }
        return ctx.prng.nextBigInt(min, max);
      },
      shrink(val: bigint): bigint[] {
        if (val === 0n) return [];
        const candidates: bigint[] = [0n];
        const half = val / 2n;
        if (half !== 0n && half !== val) candidates.push(half);
        if (val > 0n) candidates.push(val - 1n);
        if (val < 0n) candidates.push(val + 1n);
        return candidates;
      },
      boundaries(): readonly bigint[] {
        return filteredBoundaries;
      },
    };
  },

  /**
   * Date generator (including epoch 0 and invalid Date).
   */
  date(options: { min?: number; max?: number; includeInvalid?: boolean } = {}): Generator<Date> {
    const min = options.min ?? 0;
    const max = options.max ?? 2_000_000_000_000;
    const allowInvalid = options.includeInvalid ?? true;

    return {
      generate(ctx: FuzzContext): Date {
        if (allowInvalid && (ctx.isBoundaryPhase || ctx.prng.nextBoolean(0.05))) {
          return new Date(NaN);
        }
        if (ctx.isBoundaryPhase || ctx.prng.nextBoolean(0.1)) {
          return new Date(0); // 1970-01-01
        }
        const time = ctx.prng.nextInt(min, max);
        return new Date(time);
      },
      shrink(val: Date): Date[] {
        if (Number.isNaN(val.getTime()) || val.getTime() === 0) return [];
        return [new Date(0)];
      },
    };
  },

  /**
   * Constant generator returning a fixed value.
   */
  constant<T>(val: T): Generator<T> {
    return {
      generate(): T {
        return val;
      },
      shrink(): T[] {
        return [];
      },
    };
  },

  /**
   * Combinator picking one generator randomly from a set of choices.
   */
  oneOf<T>(...generators: Generator<T>[]): Generator<T> {
    if (generators.length === 0) throw new Error('Fuzz.oneOf requires at least one generator');

    return {
      generate(ctx: FuzzContext): T {
        const gen = ctx.prng.pick(generators);
        return gen.generate(ctx);
      },
      shrink(val: T): T[] {
        for (const gen of generators) {
          if (gen.shrink) {
            const shrunk = gen.shrink(val);
            if (shrunk.length > 0) return shrunk;
          }
        }
        return [];
      },
    };
  },

  /**
   * Array generator with customizable length and element generator.
   */
  array<T>(itemGen: Generator<T>, options: ArrayOptions = {}): Generator<T[]> {
    const minLen = options.minLength ?? 0;
    const maxLen = options.maxLength ?? 15;

    return {
      generate(ctx: FuzzContext): T[] {
        if (ctx.depth >= ctx.maxDepth) return [];
        const len = ctx.isBoundaryPhase && minLen === 0 && ctx.prng.nextBoolean(0.3)
          ? 0
          : ctx.prng.nextInt(minLen, maxLen);

        const arr: T[] = [];
        ctx.depth++;
        for (let i = 0; i < len; i++) {
          arr.push(itemGen.generate(ctx));
        }
        ctx.depth--;
        return arr;
      },
      shrink(val: T[]): T[][] {
        if (val.length === 0) return [];
        const candidates: T[][] = [];
        if (minLen === 0) candidates.push([]);
        if (val.length > minLen) {
          const half = Math.max(minLen, Math.floor(val.length / 2));
          candidates.push(val.slice(0, half));
          candidates.push(val.slice(1));
          candidates.push(val.slice(0, -1));
        }
        // Element-level shrinking
        if (itemGen.shrink && val.length > 0) {
          for (let i = 0; i < Math.min(val.length, 3); i++) {
            const shrunkElems = itemGen.shrink(val[i]!);
            for (const elem of shrunkElems) {
              const copy = [...val];
              copy[i] = elem;
              candidates.push(copy);
            }
          }
        }
        return candidates;
      },
    };
  },

  /**
   * Sparse array generator with missing holes / empty slots.
   */
  sparseArray<T>(itemGen: Generator<T>, options: SparseArrayOptions = {}): Generator<T[]> {
    const baseArrayGen = Fuzz.array(itemGen, options);
    const holeProb = options.holeProbability ?? 0.35;

    return {
      generate(ctx: FuzzContext): T[] {
        const arr = baseArrayGen.generate(ctx);
        for (let i = 0; i < arr.length; i++) {
          if (ctx.prng.nextBoolean(holeProb)) {
            delete arr[i]; // Create actual sparse hole
          }
        }
        return arr;
      },
      shrink(val: T[]): T[][] {
        return baseArrayGen.shrink ? baseArrayGen.shrink(val) : [];
      },
    };
  },

  /**
   * Object generator constructed from a schema shape map.
   */
  object<T extends Record<string, Generator<any>>>(
    shape: T
  ): Generator<{ [K in keyof T]: T[K] extends Generator<infer U> ? U : never }> {
    const keys = Object.keys(shape);

    return {
      generate(ctx: FuzzContext): any {
        const result: any = {};
        ctx.depth++;
        for (const k of keys) {
          result[k] = shape[k]!.generate(ctx);
        }
        ctx.depth--;
        return result;
      },
      shrink(val: any): any[] {
        const candidates: any[] = [];
        for (const k of keys) {
          const gen = shape[k]!;
          if (gen.shrink && k in val) {
            const shrunkVals = gen.shrink(val[k]);
            for (const s of shrunkVals) {
              candidates.push({ ...val, [k]: s });
            }
          }
        }
        return candidates;
      },
    };
  },

  /**
   * Record / dictionary generator with generated keys and values.
   */
  record<K extends string | number, V>(
    keyGen: Generator<K>,
    valGen: Generator<V>,
    options: RecordOptions = {}
  ): Generator<Record<K, V>> {
    const minEntries = options.minEntries ?? 0;
    const maxEntries = options.maxEntries ?? 8;

    return {
      generate(ctx: FuzzContext): Record<K, V> {
        if (ctx.depth >= ctx.maxDepth) return {} as Record<K, V>;
        const count = ctx.isBoundaryPhase && minEntries === 0 && ctx.prng.nextBoolean(0.3)
          ? 0
          : ctx.prng.nextInt(minEntries, maxEntries);

        const rec: any = {};
        ctx.depth++;
        for (let i = 0; i < count; i++) {
          const k = keyGen.generate(ctx);
          rec[k] = valGen.generate(ctx);
        }
        ctx.depth--;
        return rec;
      },
      shrink(val: Record<K, V>): Record<K, V>[] {
        const keys = Object.keys(val);
        if (keys.length === 0) return [];
        const candidates: Record<K, V>[] = [{} as Record<K, V>];
        for (const k of keys) {
          const copy: Record<string, V> = { ...val };
          delete copy[k];
          candidates.push(copy as Record<K, V>);
        }
        return candidates;
      },
    };
  },

  /**
   * Heterogeneous tuple generator.
   */
  tuple<T extends any[]>(...generators: { [K in keyof T]: Generator<T[K]> }): Generator<T> {
    return {
      generate(ctx: FuzzContext): T {
        return generators.map((g) => g.generate(ctx)) as T;
      },
      shrink(val: T): T[] {
        const candidates: T[] = [];
        for (let i = 0; i < generators.length; i++) {
          const gen = generators[i]!;
          if (gen.shrink) {
            const shrunkVals = gen.shrink(val[i]);
            for (const s of shrunkVals) {
              const copy = [...val] as T;
              copy[i] = s;
              candidates.push(copy);
            }
          }
        }
        return candidates;
      },
    };
  },

  /**
   * Map generator.
   */
  map<K, V>(
    keyGen: Generator<K>,
    valGen: Generator<V>,
    options: MapOptions = {}
  ): Generator<Map<K, V>> {
    const minSize = options.minSize ?? 0;
    const maxSize = options.maxSize ?? 8;

    return {
      generate(ctx: FuzzContext): Map<K, V> {
        const map = new Map<K, V>();
        if (ctx.depth >= ctx.maxDepth) return map;
        const count = ctx.prng.nextInt(minSize, maxSize);
        ctx.depth++;
        for (let i = 0; i < count; i++) {
          map.set(keyGen.generate(ctx), valGen.generate(ctx));
        }
        ctx.depth--;
        return map;
      },
      shrink(val: Map<K, V>): Map<K, V>[] {
        if (val.size === 0) return [];
        const candidates: Map<K, V>[] = [new Map<K, V>()];
        for (const key of val.keys()) {
          const copy = new Map(val);
          copy.delete(key);
          candidates.push(copy);
        }
        return candidates;
      },
    };
  },

  /**
   * Set generator.
   */
  set<T>(itemGen: Generator<T>, options: SetOptions = {}): Generator<Set<T>> {
    const minSize = options.minSize ?? 0;
    const maxSize = options.maxSize ?? 8;

    return {
      generate(ctx: FuzzContext): Set<T> {
        const set = new Set<T>();
        if (ctx.depth >= ctx.maxDepth) return set;
        const count = ctx.prng.nextInt(minSize, maxSize);
        ctx.depth++;
        for (let i = 0; i < count; i++) {
          set.add(itemGen.generate(ctx));
        }
        ctx.depth--;
        return set;
      },
      shrink(val: Set<T>): Set<T>[] {
        if (val.size === 0) return [];
        const candidates: Set<T>[] = [new Set<T>()];
        for (const item of val) {
          const copy = new Set(val);
          copy.delete(item);
          candidates.push(copy);
        }
        return candidates;
      },
    };
  },

  /**
   * Uint8Array generator.
   */
  uint8Array(options: ArrayOptions = {}): Generator<Uint8Array> {
    const minLen = options.minLength ?? 0;
    const maxLen = options.maxLength ?? 32;

    return {
      generate(ctx: FuzzContext): Uint8Array {
        const len = ctx.prng.nextInt(minLen, maxLen);
        const u8 = new Uint8Array(len);
        for (let i = 0; i < len; i++) {
          u8[i] = ctx.prng.nextInt(0, 255);
        }
        return u8;
      },
      shrink(val: Uint8Array): Uint8Array[] {
        if (val.length === 0) return [];
        return [new Uint8Array(0), val.slice(0, Math.floor(val.length / 2))];
      },
    };
  },

  /**
   * Int32Array generator.
   */
  int32Array(options: ArrayOptions = {}): Generator<Int32Array> {
    const minLen = options.minLength ?? 0;
    const maxLen = options.maxLength ?? 16;

    return {
      generate(ctx: FuzzContext): Int32Array {
        const len = ctx.prng.nextInt(minLen, maxLen);
        const arr = new Int32Array(len);
        for (let i = 0; i < len; i++) {
          arr[i] = ctx.prng.nextInt(-2147483648, 2147483647);
        }
        return arr;
      },
    };
  },

  /**
   * Float64Array generator.
   */
  float64Array(options: ArrayOptions = {}): Generator<Float64Array> {
    const minLen = options.minLength ?? 0;
    const maxLen = options.maxLength ?? 16;

    return {
      generate(ctx: FuzzContext): Float64Array {
        const len = ctx.prng.nextInt(minLen, maxLen);
        const arr = new Float64Array(len);
        for (let i = 0; i < len; i++) {
          arr[i] = ctx.prng.nextFloat(-1e5, 1e5);
        }
        return arr;
      },
    };
  },

  /**
   * Generates a circular graph / object referencing itself or parent nodes.
   */
  circularObject(maxDepth = 3): Generator<any> {
    return {
      generate(): any {
        const root: any = { id: 'root', depth: 0, children: [] };
        let current = root;

        for (let d = 1; d <= maxDepth; d++) {
          const child: any = { id: `node_${d}`, depth: d, parent: current, children: [] };
          current.children.push(child);
          current = child;
        }

        // Create cycle back to root or parent
        current.loopBack = root;
        root.self = root;
        return root;
      },
    };
  },

  /**
   * Arbitrary nested structure generator emitting mixed types (JSON and rich JS values).
   */
  any(maxDepth = 3): Generator<any> {
    const primitives: Generator<any>[] = [
      Fuzz.number(),
      Fuzz.string(),
      Fuzz.boolean(),
      Fuzz.bigint(),
      Fuzz.constant(null),
      Fuzz.constant(undefined),
      Fuzz.date(),
    ];

    return {
      generate(ctx: FuzzContext): any {
        if (ctx.depth >= maxDepth) {
          const prim = ctx.prng.pick(primitives);
          return prim.generate(ctx);
        }

        const choice = ctx.prng.nextInt(0, 10);
        if (choice < 4) {
          return ctx.prng.pick(primitives).generate(ctx);
        } else if (choice < 7) {
          // Array
          ctx.depth++;
          const len = ctx.prng.nextInt(0, 4);
          const arr: any[] = [];
          for (let i = 0; i < len; i++) {
            arr.push(Fuzz.any(maxDepth).generate(ctx));
          }
          ctx.depth--;
          return arr;
        } else if (choice < 9) {
          // Object
          ctx.depth++;
          const keys = ['alpha', 'beta', 'gamma', 'data', 'meta', 'status'];
          const count = ctx.prng.nextInt(1, 3);
          const obj: any = {};
          const selectedKeys = ctx.prng.sample(keys, count);
          for (const k of selectedKeys) {
            obj[k] = Fuzz.any(maxDepth).generate(ctx);
          }
          ctx.depth--;
          return obj;
        } else {
          // Map or Set
          ctx.depth++;
          const res = ctx.prng.nextBoolean()
            ? new Set([ctx.prng.nextInt(1, 10), ctx.prng.nextInt(11, 20)])
            : new Map([['key', Fuzz.any(maxDepth).generate(ctx)]]);
          ctx.depth--;
          return res;
        }
      },
    };
  },

  /**
   * Custom user-defined generator with optional shrinker.
   */
  custom<T>(fn: (ctx: FuzzContext) => T, shrinkFn?: (val: T) => T[]): Generator<T> {
    return {
      generate(ctx: FuzzContext): T {
        return fn(ctx);
      },
      shrink(val: T): T[] {
        return shrinkFn ? shrinkFn(val) : [];
      },
    };
  },
};

/**
 * Produces a full test matrix across multiple parameter generators,
 * interleaving predefined fixtures, systematic boundary states, and pseudo-random fuzz runs.
 */
export function generateFuzzMatrix(
  generators: Generator<any>[],
  options: FuzzMatrixOptions = {}
): { matrix: any[][]; seed: number } {
  const iterations = options.iterations ?? 100;
  const seed = options.seed ?? ((Date.now() ^ (Math.random() * 0x100000000)) >>> 0);
  const prng = new Prng(seed);
  const matrix: any[][] = [];

  // 1. Predefined fixtures
  if (options.predefinedSeeds && options.predefinedSeeds.length > 0) {
    for (const seedRow of options.predefinedSeeds) {
      matrix.push([...seedRow]);
    }
  }

  // 2. Boundary combination phase (first 25% of test runs)
  const boundaryCount = Math.min(Math.floor(iterations * 0.25), 25);
  for (let i = 0; i < boundaryCount; i++) {
    const row: any[] = [];
    for (const gen of generators) {
      const ctx: FuzzContext = {
        prng,
        depth: 0,
        maxDepth: options.maxDepth ?? 5,
        isBoundaryPhase: true,
      };
      row.push(gen.generate(ctx));
    }
    matrix.push(row);
  }

  // 3. Stochastic fuzzing phase (remaining iterations)
  const remaining = Math.max(0, iterations - matrix.length);
  for (let i = 0; i < remaining; i++) {
    const row: any[] = [];
    for (const gen of generators) {
      const ctx: FuzzContext = {
        prng,
        depth: 0,
        maxDepth: options.maxDepth ?? 5,
        isBoundaryPhase: false,
      };
      row.push(gen.generate(ctx));
    }
    matrix.push(row);
  }

  return { matrix, seed };
}

/**
 * Iteratively shrinks failing argument vectors to isolate the minimal reproduction fixture.
 */
export async function shrinkFailingInput(
  failingArgs: any[],
  generators: Generator<any>[],
  testPredicate: (args: any[]) => boolean | Promise<boolean>,
  maxShrinkSteps = 50
): Promise<any[]> {
  let currentMinimal = [...failingArgs];
  let steps = 0;

  for (let i = 0; i < generators.length && steps < maxShrinkSteps; i++) {
    const gen = generators[i]!;
    if (!gen.shrink) continue;

    let improved = true;
    while (improved && steps < maxShrinkSteps) {
      improved = false;
      const candidates = gen.shrink(currentMinimal[i]);

      for (const candidate of candidates) {
        steps++;
        const testArgs = [...currentMinimal];
        testArgs[i] = candidate;

        // If the candidate still fails the predicate (i.e. still triggers the bug),
        // we successfully shrunk to a smaller input
        const passed = await testPredicate(testArgs);
        if (!passed) {
          currentMinimal = testArgs;
          improved = true;
          break;
        }
      }
    }
  }

  return currentMinimal;
}
