# Combined Multi-Source Dataset Analysis & Balancing Report

**Sources Inspected:**
1. `https://github.com/crystalcoderz/NEETPYQ` (already ingested into Supabase PostgreSQL)
2. `https://github.com/raydas970-hub/jee-main-pyq` (inspected directly from cloned repository)

---

## 1. Current Supabase PostgreSQL State (Verified)

| Metric | Value |
|---|---:|
| Total `Question` rows | **1,308** |
| Topics (`BIO-01` – `BIO-10`) | **10** (range: 53 to 189 per topic) |
| Synthetic Setters (`SETTER`) | **40** (32–33 questions per setter) |
| External-image questions excluded | **114** (unverified third-party CDN) |
| Duplicate IDs skipped | **194** |
| Malformed options rejected | **1** |

---

## 2. `jee-main-pyq` Repository Analysis

### Directory & File Inventory
Although `README.md` describes years 2016–2026, the actual repository contains **only 4 JSON files** with **21 total records**:

| File | Records | Format / Schema | Valid Single-Correct MCQs | Rejection / Gap Notes |
|---|---:|---|---:|---|
| `2016/april.json` | 5 | Escaped JSON string (`\n`), `{ year, month, session, questions: [{ id, question_text, subject, difficulty, options: [{ option, value, is_correct }], correct_answer }] }` | **5** | Missing `chapter` field |
| `2017/january.json` | 5 | Escaped JSON string (`\n`, `\"`), same schema as 2016 | **5** | Missing `chapter` field |
| `2018/january.json` | 5 | `{ questions: [{ subject, topic, question }] }` | **0** | Open-ended descriptive questions; 0 options, 0 correct answer |
| `2018/april.json` | 6 | `{ questions: [{ question_text, options: { A, B, C, D }, correct_answer }] }` | **0** (or 6 without subject) | Missing `id`, `subject`, `chapter`, `difficulty`, `year` |
| **Total** | **21** | 3 distinct JSON variants | **10** (with subject) | **11 rejected** (5 non-MCQ, 6 missing subject/metadata) |

### Subject Breakdown (10 Valid `jee-main-pyq` MCQs)
- **Physics:** 4 (`2016/april.json`: 2, `2017/january.json`: 2)
- **Chemistry:** 4 (`2016/april.json`: 2, `2017/january.json`: 2)
- **Mathematics:** 2 (`2016/april.json`: 1, `2017/january.json`: 1)

### Licence & Permitted Use
- `LICENSE`: **GNU General Public License v3.0 (GPL-3.0)**.
- `README.md` Disclaimer: *"This is an unofficial repository created for educational reference. The actual exam content and official questions belong to NTA (National Test Agency)."*

---

## 3. Combined Capacity & Constraint Assessment (vs. 3,000-Question Requirement)

| Requirement | Target | Combined Available (`NEETPYQ` + `jee-main-pyq`) | Status |
|---|---:|---:|---|
| Total unique valid questions | **3,000** | **1,318** (1,308 NEET + 10 JEE) | **FAIL (-1,682 shortage)** |
| Examination topics | **10** | 10 Biology topics (`BIO-01`–`BIO-10`); JEE adds Physics, Chemistry, Math | **FAIL (cannot fit 300/topic)** |
| Questions per topic | **300** | Max topic is `BIO-06` (189); min is `BIO-10` (53); JEE STEM has 10 total | **FAIL (shortage in all 10 topics)** |
| Synthetic setters | **40 × 75** | 40 setters × 32–33 questions | **FAIL (-42 to -43 per setter)** |

### Conclusion (No Silent Relaxation or Fabrication)
Per `AGENTS.md` Section 1 (*"Never silently relax constraints. Return explicit failure with diagnostics if generation or release is impossible"*), a 3,000-question bank with 10×300 topics and 40×75 setters **cannot** be constructed from `NEETPYQ` + `jee-main-pyq` alone without fabricating questions or duplicating existing ones.

To reach 3,000 unique valid questions (10 topics × 300), at least **1,682 additional unique, single-correct MCQs** with verified subject/chapter metadata are required from additional source repositories.
