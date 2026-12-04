# Quran Dataset Audit Report

- **Generated:** 2026-12-04T15:33:09.887Z
- **Status:** PASSED (0 Blocking Errors)
- **Summary:** 0 Errors · 8 Warnings · 1 Info

## 1. Core Dataset Inventory & Statistics

| Dataset | Actual | Expected / Status |
|---|---:|---|
| Surah Metadata (`data/surahs-meta.json`) | 114 | 114 |
| Surah Content Files (`data/surah-content/`) | 114 | 114 (BOM files: 0) |
| Total Ayahs | 6,236 | 6,236 |
| Total Word Tokens | 77,429 | 77,429 |
| Unique Word Keys | 77,429 | Duplicates: 0, Invalid: 0 |
| Frequency Index (`frequency-index.json`) | 19,123 | Token sum: 77,429 |
| Exact Word Index (`exact-word.json`) | 7,033 keys | 64,973 repeated occurrences |
| Same Root Index (`same-root.json`) | 1,651 roots | 50,268 references |
| Verb Forms (`verb-forms.json`) | 41,542 | Valid references |
| Word Summaries (`data/word-summaries/`) | 114 files | 77,429 / 77,429 covered |
| Audio Segments (`data/segments/`) | 114 files | 6,236 ayahs (Inverted: 0, Overlaps: 1) |

## 2. Linguistic & Morphology Breakdown

- Missing Arabic words: **0**
- Missing Bengali word meanings: **0**
- Missing Bengali ayah translations: **0**
- Unbalanced quotes in Bengali word meanings (for human review): **0**
- Unbalanced quotes in Bengali translations (for human review): **2**
- Words with `root: null`: **27,161** (NOUN: 12,843, PARTICLE: 13,541, OTHER: 771, VERB: 5, ADJECTIVE: 1)

## 3. Blocking Errors (0)

No blocking errors detected across all datasets.

## 4. Human-Review Warnings (8)

### linguistic-review (7)

- `data/surah-content/2.json` (2:254:12): Word tagged as VERB has null root (لَّا — না)
- `data/surah-content/3.json` (3:37): Unbalanced quote in Bengali translation: অতঃপর তাঁর পালনকর্তা তাঁকে উত্তম ভাবে গ্রহণ করে নিলেন এবং তা
- `data/surah-content/4.json` (4:157:24): Word tagged as VERB has null root (مَا — না)
- `data/surah-content/5.json` (5:109:9): Word tagged as VERB has null root (لَا — "নেই)
- `data/surah-content/11.json` (11:7): Unbalanced quote in Bengali translation: তিনিই আসমান ও যমীন ছয় দিনে তৈরী করেছেন, তাঁর আরশ ছিল পানির উ
- `data/surah-content/12.json` (12:31:25): Word tagged as VERB has null root (مَا — নয়)
- `data/surah-content/68.json` (68:2:1): Word tagged as VERB has null root (مَآ — না)

### audio-segments (1)

- `data/segments/003.json` (3:175): Overlap of 661ms between index 4 (end 4099186) and index 5 (start 4098525)

## 5. Informational Notes

- `data/lookup/exact-word.json`: Indexes 7,033 repeated exact words (64,973 occurrences; single-occurrence words excluded by design)
