# GHOST PAPER — Ingestion & Rendering Architecture Plan

## 1. Security & Trust Boundaries

1. **Untrusted Input Boundary:** Raw dataset files (`questions.json` or JSON feeds) are treated as untrusted input. All HTML and MathML fragments pass through a strict `sanitize-html` allowlist (no scripts, no event handlers, no `javascript:`/`data:` URLs, no `<iframe>`/`<svg>`/`<object>`).
2. **Content & Answer Key Isolation:**
   - Question content (`contentBlocks`, `options` without `isCorrect`) is encrypted with AES-256-GCM (`services/crypto/question-cipher.ts`) before storage in PostgreSQL `JSONB` (`encryptedContent`).
   - Answer keys (`correctOptionId`) are encrypted separately (`encryptedAnswerKey`) with a distinct purpose/AAD context (`exam_answer_key`), so student-facing, centre-facing, and printable projections never receive correctness flags.
   - `AGENTS.md` compliance: Admin dashboards query operational metadata columns (`topicId`, `setterId`, `difficulty`, `contentFormats`, `validationStatus`, etc.) without unrestricted plaintext access. Explicit question preview requires an authorised role (`ADMIN` preview audit-logged, or `SETTER` own questions).
3. **SSRF-Safe Image Ingestion:**
   - External images are excluded by default unless `--allow-external-image-fetch` is passed.
   - Allowed hosts (`cdn-question-pool.getmarks.app`), `https:` only, DNS-resolved IP checked against private/loopback/link-local ranges, redirects disabled, magic bytes & `Content-Type` verified (`png`, `jpeg`, `webp`, `gif`), max 5 MB, stored locally in `data/assets/images/<sha256>.<ext>` and referenced via `asset://<sha256>` in normalised `IMAGE` blocks.

## 2. Module Layout

- `prisma/schema.prisma`: `User`, `Topic`, `ImportBatch`, `Question`, `QuestionAsset`, `AuditLog` (plus `Centre`, `Exam`, `Paper`, `PaperQuestion` foundation aligned with `AGENTS.md`).
- `services/crypto/question-cipher.ts`: AES-256-GCM envelope encryption/decryption with AAD binding (`questionId`, `version`, `purpose`).
- `services/ingestion/types.ts`: Shared TypeScript interfaces (`ContentBlock`, `NormalizedOption`, `NormalizedQuestion`, `ImportReport`, etc.).
- `services/ingestion/source-parser.ts`: Parses both `NEETPYQ` custom text-dump format and standard JSON arrays/objects.
- `services/ingestion/normalizer.ts`: Converts mixed HTML / MathML / LaTeX / `<img>` / entity strings into ordered `ContentBlock[]` (`TEXT`, `HTML`, `MATHML`, `IMAGE`), sanitises HTML/MathML, decodes entities, preserves mathematical symbols and negation.
- `services/ingestion/validator.ts`: Validates required fields, single-correct MCQ constraint, unique option IDs, balanced MathML, safe HTML, valid topic, finite difficulty, and required image assets.
- `services/ingestion/deduplicator.ts`: Canonical SHA-256 content fingerprinting (preserving numbers, math symbols, and negation) + source ID deduplication.
- `services/ingestion/topic-classifier.ts`: Maps 19 NEET Biology chapters to the 10 `BIO-01`..`BIO-10` topics with shortage diagnostics.
- `services/ingestion/setter-assigner.ts`: Deterministic 40 synthetic setters (`SYNTH-SETTER-01`..`40`), balanced across topics so paper generation can satisfy <=6 questions/setter; supports strict 3,000 mode (40×75) and partial-dataset diagnostics.
- `services/ingestion/difficulty-assigner.ts`: Reproducible seeded difficulty assignment (`b` in `[-2.0, +2.0]`) supporting IRT `P(correct) = 1/(1 + exp(-(theta - b)))` at `theta in {-1, 0, +1}`, clearly labelled `SYNTHETIC_DEMO`.
- `services/ingestion/image-fetcher.ts`: SSRF-safe image downloader and local asset store.
- `services/ingestion/pipeline.ts`: End-to-end orchestrator + idempotent Prisma batch persistence + `ImportBatch` reporting.
- `scripts/import-questions.ts`: CLI supporting `--dry-run`, `--validate-only`, `--analyze`, `--source`, `--limit`, `--seed`, `--allow-external-image-fetch`, `--strict-3000`.
- `components/questions/*`: `QuestionRenderer`, `ContentRenderer`, `MathRenderer`, `ImageRenderer`, `OptionRenderer`, `QuestionCard`, `QuestionPreview`, `PrintableQuestion`, `QuestionBankTable`.
- `app/api/v1/questions/*` & `app/(admin)/admin/question-bank/page.tsx`: Authorised API endpoints and dark-navy security SaaS dashboard.
