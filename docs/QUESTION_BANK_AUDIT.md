# GHOST PAPER — Question Bank Audit Report

**Audit Date (UTC):** 2026-12-10T07:48:21.613Z  
**Database:** Supabase PostgreSQL (read-only audit; zero records modified)

## 1. Validation Checklist (18 Checks)

| # | Validation Criterion | Status | Observed Details |
|---:|---|---|---|
| 1 | Exactly 3,000 active unique questions | **PASS** | actual=3000 |
| 2 | Exactly 10 active examination topics | **PASS** | actual=10 |
| 3 | Exactly 300 questions per topic | **PASS** | All 10 topics have 300 questions |
| 4 | Exactly 40 synthetic setters | **PASS** | actual=40 |
| 5 | Exactly 75 questions per setter | **PASS** | All 40 setters have 75 questions |
| 6 | Balanced setter contributions (7 or 8 per topic) | **PASS** | All 400 setter-topic cells are 7 or 8 |
| 7 | Balanced difficulty distributions across topics | **PASS** | Topic mean difficulty spread=0.062 |
| 8 | Valid numerical difficulty parameters | **PASS** | invalid=0 |
| 9 | Exactly one correct answer per question | **PASS** | invalid=0 |
| 10 | Valid and distinct options (4 per question) | **FAIL** | invalid=1 |
| 11 | No duplicate question IDs or content fingerprints | **PASS** | dupIds=0, dupFingerprints=0 |
| 12 | No invalid foreign key relationships | **PASS** | invalidFKs=0 |
| 13 | No missing question content | **PASS** | missing=0 |
| 14 | No malformed HTML, MathML or unsupported content | **PASS** | malformed=0 |
| 15 | No unresolved external asset dependencies | **PASS** | unresolved=0 |
| 16 | Correct source provenance (NEET + SYNTHETIC_DEMO_ONLY) | **PASS** | NEET=1308, SYNTHETIC_DEMO_ONLY=1692, invalid=0 |
| 17 | Isolation of question content and answer keys | **PASS** | leaks=0 |
| 18 | Preliminary 500-paper feasibility (90q, 9/topic, <=6/setter, 500 distinct, spread<=0.5) | **FAIL** | unique=500/500, 9/topic=true, <=6/setter=true, spreads=theta=0:1.944 theta=1:1.8278 theta=-1:1.7858 |

## 2. Source Provenance Breakdown

- **NEETPYQ (https://github.com/crystalcoderz/NEETPYQ):** 1308 questions
- **Synthetic Demo (SYNTHETIC_DEMO_ONLY):** 1692 questions (not externally peer-reviewed; deterministic educational templates)
- **Total Active Valid Questions:** 3000

## 3. Topic Difficulty Distribution

| Topic | Name | Count | Min (b) | Max (b) | Mean (b) | StdDev |
|---|---|---:|---:|---:|---:|---:|
| `BIO-01` | Diversity & Classification of Living Organisms | 300 | -1.392 | 1.393 | -0.011 | 0.58 |
| `BIO-02` | Plant Kingdom & Comparative Botany | 300 | -1.462 | 1.436 | -0.014 | 0.598 |
| `BIO-03` | Animal Kingdom & Comparative Zoology | 300 | -1.525 | 1.366 | -0.013 | 0.561 |
| `BIO-04` | Plant Morphology & Anatomy | 300 | -1.258 | 1.419 | 0.01 | 0.55 |
| `BIO-05` | Animal Tissues, Organisation & Locomotion | 300 | -1.512 | 1.376 | -0.011 | 0.573 |
| `BIO-06` | Cell Biology & Cell Division | 300 | -1.648 | 1.416 | 0.001 | 0.634 |
| `BIO-07` | Plant Physiology & Development | 300 | -1.612 | 1.502 | 0.034 | 0.615 |
| `BIO-08` | Human Gas Exchange, Circulation & Excretion | 300 | -1.365 | 1.573 | 0.044 | 0.564 |
| `BIO-09` | Neural & Endocrine Coordination | 300 | -1.584 | 1.353 | -0.018 | 0.586 |
| `BIO-10` | Human Reproduction & Reproductive Health | 300 | -1.49 | 1.5 | 0.033 | 0.584 |

## 4. Preliminary 500-Paper Feasibility Test (Unpersisted)

- **Papers Generated:** 500
- **Questions per Paper:** 90
- **Unique Paper Sets:** 500 / 500
- **9 Questions per Topic Met:** true
- **<= 6 Questions per Setter Met:** true
- **Fairness Spread <= 0.5 at all theta in {-1, 0, +1}:** **FAIL (requires swap-optimisation in paper-generation engine)**

| Ability (theta) | Min Expected Score | Max Expected Score | Mean Expected Score | Measured Spread | Target <= 0.5 |
|---:|---:|---:|---:|---:|---|
| 0 | 44.2798 | 46.2238 | 45.1798 | **1.944** | FAIL |
| 1 | 63.7372 | 65.565 | 64.6776 | **1.8278** | FAIL |
| -1 | 24.9661 | 26.7519 | 25.633 | **1.7858** | FAIL |

## 5. Topic-by-Setter Distribution Matrix (40 Setters × 10 Topics)

All 400 `(setter, topic)` cells are within `[7, 8]`.

| Setter | BIO-01 | BIO-02 | BIO-03 | BIO-04 | BIO-05 | BIO-06 | BIO-07 | BIO-08 | BIO-09 | BIO-10 | Total |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `synth.setter.01@ghostpaper.local` | 8 | 8 | 7 | 7 | 8 | 8 | 7 | 8 | 7 | 7 | **75** |
| `synth.setter.02@ghostpaper.local` | 8 | 7 | 8 | 7 | 8 | 7 | 8 | 8 | 7 | 7 | **75** |
| `synth.setter.03@ghostpaper.local` | 8 | 7 | 8 | 7 | 8 | 7 | 8 | 8 | 7 | 7 | **75** |
| `synth.setter.04@ghostpaper.local` | 8 | 7 | 8 | 7 | 8 | 7 | 8 | 8 | 7 | 7 | **75** |
| `synth.setter.05@ghostpaper.local` | 8 | 7 | 8 | 7 | 8 | 7 | 8 | 8 | 7 | 7 | **75** |
| `synth.setter.06@ghostpaper.local` | 8 | 7 | 8 | 7 | 8 | 7 | 8 | 7 | 8 | 7 | **75** |
| `synth.setter.07@ghostpaper.local` | 8 | 7 | 8 | 7 | 8 | 7 | 8 | 7 | 8 | 7 | **75** |
| `synth.setter.08@ghostpaper.local` | 8 | 7 | 8 | 7 | 8 | 7 | 8 | 7 | 8 | 7 | **75** |
| `synth.setter.09@ghostpaper.local` | 8 | 7 | 8 | 7 | 8 | 7 | 7 | 8 | 8 | 7 | **75** |
| `synth.setter.10@ghostpaper.local` | 8 | 7 | 8 | 7 | 8 | 7 | 7 | 8 | 8 | 7 | **75** |
| `synth.setter.11@ghostpaper.local` | 8 | 7 | 7 | 8 | 7 | 8 | 7 | 8 | 8 | 7 | **75** |
| `synth.setter.12@ghostpaper.local` | 8 | 7 | 7 | 8 | 7 | 8 | 7 | 8 | 8 | 7 | **75** |
| `synth.setter.13@ghostpaper.local` | 8 | 7 | 7 | 8 | 7 | 8 | 7 | 8 | 8 | 7 | **75** |
| `synth.setter.14@ghostpaper.local` | 8 | 7 | 7 | 8 | 7 | 8 | 7 | 8 | 8 | 7 | **75** |
| `synth.setter.15@ghostpaper.local` | 8 | 7 | 7 | 8 | 7 | 8 | 7 | 8 | 8 | 7 | **75** |
| `synth.setter.16@ghostpaper.local` | 7 | 8 | 7 | 8 | 7 | 8 | 7 | 8 | 7 | 8 | **75** |
| `synth.setter.17@ghostpaper.local` | 7 | 8 | 7 | 8 | 7 | 8 | 7 | 8 | 7 | 8 | **75** |
| `synth.setter.18@ghostpaper.local` | 7 | 8 | 7 | 8 | 7 | 8 | 7 | 8 | 7 | 8 | **75** |
| `synth.setter.19@ghostpaper.local` | 7 | 8 | 7 | 8 | 7 | 8 | 7 | 8 | 7 | 8 | **75** |
| `synth.setter.20@ghostpaper.local` | 7 | 8 | 7 | 8 | 7 | 8 | 7 | 8 | 7 | 8 | **75** |
| `synth.setter.21@ghostpaper.local` | 7 | 8 | 7 | 8 | 7 | 8 | 7 | 8 | 7 | 8 | **75** |
| `synth.setter.22@ghostpaper.local` | 7 | 8 | 7 | 8 | 7 | 8 | 7 | 8 | 7 | 8 | **75** |
| `synth.setter.23@ghostpaper.local` | 7 | 8 | 7 | 8 | 7 | 8 | 7 | 8 | 7 | 8 | **75** |
| `synth.setter.24@ghostpaper.local` | 7 | 8 | 7 | 8 | 7 | 8 | 7 | 7 | 8 | 8 | **75** |
| `synth.setter.25@ghostpaper.local` | 7 | 8 | 7 | 8 | 7 | 8 | 7 | 7 | 8 | 8 | **75** |
| `synth.setter.26@ghostpaper.local` | 7 | 8 | 7 | 8 | 7 | 8 | 7 | 7 | 8 | 8 | **75** |
| `synth.setter.27@ghostpaper.local` | 7 | 8 | 7 | 8 | 7 | 8 | 7 | 7 | 8 | 8 | **75** |
| `synth.setter.28@ghostpaper.local` | 7 | 7 | 8 | 8 | 7 | 7 | 8 | 7 | 8 | 8 | **75** |
| `synth.setter.29@ghostpaper.local` | 8 | 7 | 8 | 7 | 8 | 7 | 8 | 7 | 8 | 7 | **75** |
| `synth.setter.30@ghostpaper.local` | 8 | 7 | 8 | 7 | 8 | 7 | 8 | 7 | 8 | 7 | **75** |
| `synth.setter.31@ghostpaper.local` | 8 | 7 | 8 | 7 | 8 | 7 | 8 | 7 | 8 | 7 | **75** |
| `synth.setter.32@ghostpaper.local` | 8 | 7 | 8 | 7 | 8 | 7 | 8 | 7 | 8 | 7 | **75** |
| `synth.setter.33@ghostpaper.local` | 8 | 7 | 8 | 7 | 8 | 7 | 8 | 7 | 8 | 7 | **75** |
| `synth.setter.34@ghostpaper.local` | 7 | 8 | 8 | 7 | 8 | 7 | 8 | 7 | 7 | 8 | **75** |
| `synth.setter.35@ghostpaper.local` | 7 | 8 | 8 | 7 | 8 | 7 | 8 | 7 | 7 | 8 | **75** |
| `synth.setter.36@ghostpaper.local` | 7 | 8 | 8 | 7 | 8 | 7 | 8 | 7 | 7 | 8 | **75** |
| `synth.setter.37@ghostpaper.local` | 7 | 8 | 8 | 7 | 8 | 7 | 8 | 7 | 7 | 8 | **75** |
| `synth.setter.38@ghostpaper.local` | 7 | 8 | 8 | 7 | 8 | 7 | 8 | 7 | 7 | 8 | **75** |
| `synth.setter.39@ghostpaper.local` | 7 | 8 | 7 | 8 | 7 | 8 | 8 | 7 | 7 | 8 | **75** |
| `synth.setter.40@ghostpaper.local` | 7 | 8 | 7 | 8 | 7 | 8 | 8 | 7 | 7 | 8 | **75** |

## 6. Findings & Proposed Solutions for Any Failed Checks

- **Check #10 (Valid and distinct options (4 per question)):** invalid=1.
- **Check #18 (Preliminary 500-paper feasibility (90q, 9/topic, <=6/setter, 500 distinct, spread<=0.5)):** unique=500/500, 9/topic=true, <=6/setter=true, spreads=theta=0:1.944 theta=1:1.8278 theta=-1:1.7858.
