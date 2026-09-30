# Contributing to hyper-racer

Thank you for your interest in contributing to **hyper-racer**! We welcome bug reports, pull requests, algorithmic improvements, and new reporting formats.

---

## 🛠️ Development Setup

### Prerequisites
- **Bun** (v1.0.0+) or **Node.js** (v18.0.0+)
- **Git**

### Installation
```bash
# Clone the repository
git clone https://github.com/your-username/hyper-racer.git
cd hyper-racer

# Install dependencies (if developing with TypeScript tooling)
bun install # or npm install
```

---

## 🧪 Testing Guidelines

Before opening a pull request, ensure all tests pass:

```bash
# Run tests with Bun
bun test

# Run tests with Node.js
npm test
```

### Adding New Test Cases
Place unit tests in `tests/index.test.ts` (and `tests/index.test.js`). Verify:
1. Nanosecond timing monotonic precision.
2. Invariant fuzzing and structural deep equality.
3. Statistical metric bounds (p50, p95, min, max, ops/sec).
4. Adaptive route auto-calibration and fallback recovery.

---

## 🏎️ Running Benchmarks

```bash
# Run the interactive showcase benchmark
bun run examples/showcase.ts
# or with Node.js
node examples/showcase.js
```

---

## 📜 Pull Request Process

1. Create a feature branch: `git checkout -b feature/my-new-feature`
2. Follow strict TypeScript conventions and formatting (`npm run format`).
3. Ensure zero external dependencies for core modules.
4. Submit the PR with a descriptive title and benchmark results if proposing performance-related changes.
