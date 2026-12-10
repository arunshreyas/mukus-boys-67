# Proposed 10-Topic Classification Mapping

GHOST PAPER requires **exactly 10 examination topics**. All 19 Biology chapters from `NEETPYQ` are mapped below into 10 biologically coherent topics, preserving `subject` (`Biology`) and `originalChapter` metadata on every question.

## Topic Mapping Table

| # | Topic Code | Examination Topic Name | Mapped Source Chapters | Unique Available | Target | Shortage |
|---|---|---|---|---:|---:|---:|
| 1 | `BIO-01` | Diversity & Classification of Living Organisms | The Living World (22), Biological Classification (116) | 138 | 300 | -162 |
| 2 | `BIO-02` | Plant Kingdom & Comparative Botany | Plant Kingdom (99) | 99 | 300 | -201 |
| 3 | `BIO-03` | Animal Kingdom & Comparative Zoology | Animal Kingdom (113) | 113 | 300 | -187 |
| 4 | `BIO-04` | Plant Morphology & Anatomy | Morphology of Flowering Plants (129), Anatomy of Flowering Plants (67) | 196 | 300 | -104 |
| 5 | `BIO-05` | Animal Tissues, Organisation & Locomotion | Structural Organisation in Animals (57), Locomotion and Movement (47) | 104 | 300 | -196 |
| 6 | `BIO-06` | Cell Biology & Cell Division | Cell - The Unit of Life (119), Cell Cycle and Cell Division (84) | 203 | 300 | -97 |
| 7 | `BIO-07` | Plant Physiology & Development | Photosynthesis in Higher Plants (71), Respiration in Plants (51), Plant - Growth and Development (65) | 187 | 300 | -113 |
| 8 | `BIO-08` | Human Gas Exchange, Circulation & Excretion | Breathing and Exchange of Gases (48), Body Fluids and Circulation (88), Excretory Products and their Elimination (54) | 190 | 300 | -110 |
| 9 | `BIO-09` | Neural & Endocrine Coordination | Neural Control and Coordination (40), Chemical Coordination and Integration (82) | 122 | 300 | -178 |
| 10 | `BIO-10` | Human Reproduction & Reproductive Health | Reproductive Health (57) | 57 | 300 | -243 |
| | | **Total** | **19 Chapters** | **1,409** | **3,000** | **-1,591** |

## Rationale & Constraints

1. **Biological Coherence:** Each topic groups closely related NCERT/NEET units (e.g., plant physiology chapters together, human physiological transport/exchange systems together, neural + chemical coordination together). No unrelated subjects are merged.
2. **1-to-1 Chapter Assignment:** Every question belongs to **exactly one** assigned topic based on its canonical `Chapter` field.
3. **Explicit Shortage Reporting:** Because the source repository only contains 1,409 unique questions (1,309 excluding external-image questions), no topic reaches 300 questions. The pipeline reports this shortage explicitly and never duplicates questions to pad counts.
