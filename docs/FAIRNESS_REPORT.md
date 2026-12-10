# Phase 2 — Mathematical Fairness Report

**Model:** 1PL Logistic IRT $P(\theta, b) = \frac{1}{1 + e^{-(\theta - b)}}$, $E(\theta, \text{paper}) = \sum_{i=1}^{90} P(\theta, b_i)$  
**Threshold:** $\text{max} - \text{min} \le 0.5000$ marks at $\theta \in \{-1, 0, +1\}$ (evaluated at full IEEE-754 double precision)

> **Calibration Disclaimer:** Synthetic difficulty parameters (`b`) demonstrate the mathematical fairness model and optimisation engine; they do not represent empirically calibrated student performance.

## Measured Results — Isolated E2E Exam (`cmxhi5ee90000rkwej32wd3pd`)

| Ability ($\theta$) | Min Expected Score | Max Expected Score | Mean Expected Score | Std Dev | Spread | Threshold | Status |
|---:|---:|---:|---:|---:|---:|---:|---|
| `-1` | 25.1784 | 25.6647 | 25.5049 | 0.0903 | **0.4864** | 0.5000 | **PASS** |
| `0` | 44.8468 | 45.2823 | 45.0676 | 0.0822 | **0.4355** | 0.5000 | **PASS** |
| `+1` | 64.4607 | 64.9390 | 64.6122 | 0.0881 | **0.4782** | 0.5000 | **PASS** |

## Historical Unoptimised Baseline vs. Optimised Engine
- Unoptimised stratified sampler spreads: `1.7858` ($\theta=-1$), `1.9440` ($\theta=0$), `1.8278` ($\theta=+1$).
- Constrained same-topic swap optimiser (`gp-stratified-swap-v1`) satisfies $\le 0.5$ across all three ability levels simultaneously while preserving 9/topic, 90 unique questions, $\le 6$/setter, and 500 distinct canonical hashes.
