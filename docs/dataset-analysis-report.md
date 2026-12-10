# NEETPYQ Dataset Analysis Report

**Source Repository:** `https://github.com/crystalcoderz/NEETPYQ`  
**Inspected File:** `questions.json` (817,639 bytes) & `README.md` (3,688 bytes)

## 1. Repository Directory Structure

```text
NEETPYQ/
├── README.md
└── questions.json
```

> **Note:** Despite the `.json` extension, `questions.json` is **not** valid JSON. It is a custom line-oriented text dump beginning with a header line (`Found 1618 question IDs to fetch.`) followed by blank-line-separated question blocks. Any ingestion parser must handle this actual format (and optionally structured JSON if future files use it) rather than assuming `JSON.parse()`.

## 2. Actual Record Format & Field Names

Each block in `questions.json` has the following fields:

| Field | Type / Format | Example |
|---|---|---|
| `ID:` | 24-char hex string (Mongo ObjectId-like) | `66bcc088ae81d148616b2a0e` |
| `Question:` | Multi-line string (plain text, HTML, MathML, LaTeX `$...$`, `<img>`, `<table>`) | `House fly belongs to<img src="..."><br>family.` |
| `Chapter:` | String (chapter name) | `The Living World` |
| `Subject:` | String (subject name) | `Biology` |
| `Exam:` | String (examination name) | `NEET` |
| `Options:` | 4 lines formatted `A: <content> (Correct: True\|False)` | `B: Muscidae (Correct: True)` |

## 3. Quantitative Summary

| Metric | Count | Notes |
|---|---:|---|
| Header declared count | 1,618 | Header string: `"Found 1618 question IDs to fetch."` |
| Actual ID blocks parsed | 1,617 | 1 fewer than header claims |
| Duplicate IDs / Duplicate records | 208 | Exact duplicate blocks of existing IDs |
| **Unique questions** | **1,409** | Unique by both `ID` and canonical `question + options` |
| Valid 4-option single-correct MCQs (unique) | 1,409 | Every unique block has 4 options (`A`–`D`) and exactly 1 `(Correct: True)` |
| Missing required fields | 0 | All 1,617 blocks have non-empty `ID`, `Question`, `Chapter`, `Subject`, `Exam`, `Options` |
| Malformed blocks | 0 | All 1,617 blocks match the expected field grammar |
| Subjects | 1 | `Biology` (1,409 unique) |
| Examination types | 1 | `NEET` (1,409 unique) |
| Chapters | 19 | See Section 4 |

### Content Format Breakdown (among 1,409 unique questions)

| Format Feature | Unique Count | Notes |
|---|---:|---|
| HTML tags (`<p>`, `<br>`, `<table>`, `<sup>`, `<sub>`, `<ul>`, `<li>`, `<strong>`, `<em>`, etc.) | 322 | Includes tables in both questions and options |
| MathML (`<math xmlns="http://www.w3.org/1998/Math/MathML">...`) | 76 | Uses `<mi>`, `<mn>`, `<mo>`, `<mrow>`, `<msup>`, `<msub>`, `<mfenced>`, `<mtable>`, `<mtr>`, `<mtd>`, `<mtext>` |
| Inline LaTeX (`$...$`) | 168 | e.g. `$X$`, `$\mathrm{c}, \mathrm{d}$` |
| External `<img>` tags | 100 | 154 total image references across 100 unique questions (questions & options) |
| HTML entities (`&nbsp;`, `&ndash;`, etc.) | 135 | Decoded during normalisation |

All 154 external image references point to a single host: `cdn-question-pool.getmarks.app`.

## 4. Chapter Distribution (Unique Questions)

| Chapter | Unique Count |
|---|---:|
| The Living World | 22 |
| Biological Classification | 116 |
| Plant Kingdom | 99 |
| Animal Kingdom | 113 |
| Morphology of Flowering Plants | 129 |
| Anatomy of Flowering Plants | 67 |
| Structural Organisation in Animals | 57 |
| Cell Cycle and Cell Division | 84 |
| Cell - The Unit of Life | 119 |
| Plant - Growth and Development | 65 |
| Respiration in Plants | 51 |
| Photosynthesis in Higher Plants | 71 |
| Chemical Coordination and Integration | 82 |
| Body Fluids and Circulation | 88 |
| Neural Control and Coordination | 40 |
| Excretory Products and their Elimination | 54 |
| Breathing and Exchange of Gases | 48 |
| Locomotion and Movement | 47 |
| Reproductive Health | 57 |
| **Total** | **1,409** |

## 5. Licence & Redistribution Assessment

- `README.md` states: *"This project is licensed under the MIT License. Use, modify, and share it freely for educational purposes."*
- However, `README.md` also notes that diagram images are hosted externally at `https://cdn-question-pool.getmarks.app/...`. Those third-party CDN assets do **not** include an explicit MIT licence grant in the repository.
- **Policy Decision:**
  1. Never commit the raw `NEETPYQ` dataset or downloaded images to this repository (`data/` is gitignored).
  2. By default, questions with external `<img>` references are **excluded** from the offline-ready question bank unless `--allow-external-image-fetch` is explicitly enabled and every required image is securely fetched (SSRF-checked, host-allowlisted, magic-byte & size validated) and stored as a local managed asset for offline packaging.
  3. Never produce an examination paper containing broken or remote-only image references.

## 6. Capacity Gap vs. GHOST PAPER 3,000-Question Target

- GHOST PAPER's full-scale demonstration target is **3,000** questions (10 topics × 300 questions; 40 setters × 75 questions).
- `NEETPYQ` contains only **1,409** unique Biology questions (**1,309** without external images).
- **Shortage:** **1,591** questions (or **1,691** excluding external-image questions).
- Per `AGENTS.md` and Phase 4 rules, we **never silently duplicate questions** to reach 3,000. Instead, the ingestion pipeline imports the verified unique dataset, reports the exact per-topic shortage, and validates constraints explicitly.
