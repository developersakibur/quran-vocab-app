import fs from 'node:fs';
import path from 'node:path';
import {
  type AyahSegmentRecord,
  hasUnbalancedQuotes,
  normalizeArabicForSearch,
  stripUtf8Bom,
  validateAyahSegments,
  validateWordKey,
} from './quran-normalizer';

export type IssueSeverity = 'ERROR' | 'WARNING' | 'INFO';

export interface AuditIssue {
  severity: IssueSeverity;
  category: string;
  file: string;
  reference?: string;
  message: string;
}

export interface SurahMetaRecord {
  surah: number;
  name_arabic: string;
  name_transliteration: string;
  name_bn: string;
  type: string;
  total_ayahs: number;
  total_words: number;
}

export interface QuranWordRecord {
  key: string;
  position: number;
  arabic: string;
  meaning_bn: string;
  root: string | null;
  word_type: string;
  is_verb: boolean;
}

export interface QuranAyahRecord {
  surah: number;
  ayah: number;
  verse_key: string;
  arabic: string;
  translation_bn: string;
  words: QuranWordRecord[];
}

export interface SurahContentFile {
  surah: number;
  total_ayahs: number;
  ayahs: QuranAyahRecord[];
}

export interface AuditSummaryStats {
  surahMetaCount: number;
  surahContentFiles: number;
  surahContentBomFiles: number;
  totalAyahs: number;
  totalWords: number;
  uniqueWordKeys: number;
  duplicateWordKeys: number;
  invalidWordKeys: number;
  missingArabicWords: number;
  missingBengaliMeanings: number;
  missingAyahTranslations: number;
  unbalancedQuoteMeanings: number;
  unbalancedQuoteTranslations: number;
  rootNullTotal: number;
  rootNullByWordType: Record<string, number>;
  frequencyIndexEntries: number;
  frequencyIndexTokenSum: number;
  exactWordKeys: number;
  exactWordRefs: number;
  sameRootKeys: number;
  sameRootRefs: number;
  verbFormsEntries: number;
  wordSummariesFiles: number;
  wordSummariesEntries: number;
  segmentFiles: number;
  segmentAyahs: number;
  segmentInvertedCount: number;
  segmentOverlapCount: number;
  errorCount: number;
  warningCount: number;
  infoCount: number;
}

export interface AuditReport {
  generatedAt: string;
  rootDir: string;
  passed: boolean;
  stats: AuditSummaryStats;
  issues: AuditIssue[];
}

export interface DatasetManifest {
  datasetVersion: string;
  generatedAt: string;
  validationStatus: 'passed' | 'passed_with_warnings' | 'failed';
  counts: {
    surahs: number;
    ayahs: number;
    words: number;
    frequencyIndexUnique: number;
    exactWordKeys: number;
    sameRootKeys: number;
    verbFormsEntries: number;
    wordSummariesEntries: number;
    segmentFiles: number;
  };
  files: {
    surahsMeta: string;
    surahContentDir: string;
    lookupDir: string;
    segmentsDir: string;
    wordSummariesDir: string;
  };
  validationSummary: {
    errors: number;
    warnings: number;
    info: number;
  };
}

const EXPECTED_SURAHS = 114;
const EXPECTED_AYAHS = 6236;
const EXPECTED_WORDS = 77429;
const VALID_SURAH_TYPES = new Set(['makki', 'madani', 'meccan', 'medinan', 'মাক্কী', 'মাদানী']);

function readJsonStrict<T>(filePath: string): { data: T; hasBom: boolean } {
  const raw = fs.readFileSync(filePath, 'utf8');
  const { content, hasBom } = stripUtf8Bom(raw);
  return { data: JSON.parse(content) as T, hasBom };
}

/**
 * Runs a comprehensive, read-only audit across all Quran datasets in `data/`.
 */
export function runQuranDataAudit(rootDir: string): AuditReport {
  const dataDir = path.join(rootDir, 'data');
  const issues: AuditIssue[] = [];

  const stats: AuditSummaryStats = {
    surahMetaCount: 0,
    surahContentFiles: 0,
    surahContentBomFiles: 0,
    totalAyahs: 0,
    totalWords: 0,
    uniqueWordKeys: 0,
    duplicateWordKeys: 0,
    invalidWordKeys: 0,
    missingArabicWords: 0,
    missingBengaliMeanings: 0,
    missingAyahTranslations: 0,
    unbalancedQuoteMeanings: 0,
    unbalancedQuoteTranslations: 0,
    rootNullTotal: 0,
    rootNullByWordType: {},
    frequencyIndexEntries: 0,
    frequencyIndexTokenSum: 0,
    exactWordKeys: 0,
    exactWordRefs: 0,
    sameRootKeys: 0,
    sameRootRefs: 0,
    verbFormsEntries: 0,
    wordSummariesFiles: 0,
    wordSummariesEntries: 0,
    segmentFiles: 0,
    segmentAyahs: 0,
    segmentInvertedCount: 0,
    segmentOverlapCount: 0,
    errorCount: 0,
    warningCount: 0,
    infoCount: 0,
  };

  // ---------------------------------------------------------------------------
  // 1. Validate data/surahs-meta.json
  // ---------------------------------------------------------------------------
  const metaPath = path.join(dataDir, 'surahs-meta.json');
  const metaBySurah = new Map<number, SurahMetaRecord>();

  if (!fs.existsSync(metaPath)) {
    issues.push({
      severity: 'ERROR',
      category: 'surah-metadata',
      file: 'data/surahs-meta.json',
      message: 'Missing required file data/surahs-meta.json',
    });
  } else {
    try {
      const { data: metaList, hasBom } = readJsonStrict<SurahMetaRecord[]>(metaPath);
      if (hasBom) {
        issues.push({
          severity: 'WARNING',
          category: 'encoding',
          file: 'data/surahs-meta.json',
          message: 'Contains UTF-8 BOM prefix (U+FEFF)',
        });
      }

      if (!Array.isArray(metaList)) {
        issues.push({
          severity: 'ERROR',
          category: 'surah-metadata',
          file: 'data/surahs-meta.json',
          message: 'surahs-meta.json must be a JSON array',
        });
      } else {
        stats.surahMetaCount = metaList.length;
        if (metaList.length !== EXPECTED_SURAHS) {
          issues.push({
            severity: 'ERROR',
            category: 'surah-metadata',
            file: 'data/surahs-meta.json',
            message: `Expected ${EXPECTED_SURAHS} surahs, found ${metaList.length}`,
          });
        }

        let metaAyahSum = 0;
        for (const item of metaList) {
          const sNum = Number(item.surah);
          if (!Number.isInteger(sNum) || sNum < 1 || sNum > EXPECTED_SURAHS) {
            issues.push({
              severity: 'ERROR',
              category: 'surah-metadata',
              file: 'data/surahs-meta.json',
              reference: String(item.surah),
              message: `Invalid surah number: ${item.surah}`,
            });
            continue;
          }
          if (metaBySurah.has(sNum)) {
            issues.push({
              severity: 'ERROR',
              category: 'surah-metadata',
              file: 'data/surahs-meta.json',
              reference: String(sNum),
              message: `Duplicate surah number ${sNum}`,
            });
          }
          metaBySurah.set(sNum, item);
          metaAyahSum += Number(item.total_ayahs || 0);

          if (!item.name_arabic || !item.name_bn || !item.name_transliteration) {
            issues.push({
              severity: 'ERROR',
              category: 'surah-metadata',
              file: 'data/surahs-meta.json',
              reference: String(sNum),
              message: `Surah ${sNum} is missing required name fields`,
            });
          }
          if (!VALID_SURAH_TYPES.has(String(item.type || '').trim().toLowerCase())) {
            issues.push({
              severity: 'WARNING',
              category: 'surah-metadata',
              file: 'data/surahs-meta.json',
              reference: String(sNum),
              message: `Unexpected surah type "${item.type}" for Surah ${sNum}`,
            });
          }
        }

        if (metaAyahSum !== EXPECTED_AYAHS) {
          issues.push({
            severity: 'ERROR',
            category: 'surah-metadata',
            file: 'data/surahs-meta.json',
            message: `Meta total_ayahs sum is ${metaAyahSum}, expected ${EXPECTED_AYAHS}`,
          });
        }
      }
    } catch (err) {
      issues.push({
        severity: 'ERROR',
        category: 'surah-metadata',
        file: 'data/surahs-meta.json',
        message: `JSON parse failed: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  }

  // ---------------------------------------------------------------------------
  // 2. Validate data/surah-content/1..114.json
  // ---------------------------------------------------------------------------
  const wordKeySet = new Set<string>();
  const wordMetaMap = new Map<string, { arabic: string; normalized: string; root: string | null }>();
  const ayahWordCountMap = new Map<string, number>();
  const verseKeySet = new Set<string>();

  for (let s = 1; s <= EXPECTED_SURAHS; s++) {
    const rel = `data/surah-content/${s}.json`;
    const full = path.join(rootDir, rel);
    if (!fs.existsSync(full)) {
      issues.push({
        severity: 'ERROR',
        category: 'surah-content',
        file: rel,
        message: `Missing Surah content file for Surah ${s}`,
      });
      continue;
    }

    stats.surahContentFiles++;
    let parsed: { data: SurahContentFile; hasBom: boolean };
    try {
      parsed = readJsonStrict<SurahContentFile>(full);
    } catch (err) {
      issues.push({
        severity: 'ERROR',
        category: 'surah-content',
        file: rel,
        message: `Malformed JSON: ${err instanceof Error ? err.message : String(err)}`,
      });
      continue;
    }

    if (parsed.hasBom) {
      stats.surahContentBomFiles++;
    }

    const content = parsed.data;
    const ayahs = Array.isArray(content.ayahs) ? content.ayahs : [];
    const meta = metaBySurah.get(s);

    if (Number(content.surah) !== s) {
      issues.push({
        severity: 'ERROR',
        category: 'surah-content',
        file: rel,
        message: `Surah field (${content.surah}) does not match filename (${s})`,
      });
    }

    if (meta && ayahs.length !== Number(meta.total_ayahs)) {
      issues.push({
        severity: 'ERROR',
        category: 'surah-content',
        file: rel,
        message: `Ayah count (${ayahs.length}) does not match surahs-meta.json (${meta.total_ayahs})`,
      });
    }

    let surahWords = 0;
    let expectedAyahNum = 1;

    for (const a of ayahs) {
      stats.totalAyahs++;
      const aNum = Number(a.ayah);
      const expectedVk = `${s}:${aNum}`;

      if (aNum !== expectedAyahNum) {
        issues.push({
          severity: 'ERROR',
          category: 'surah-content',
          file: rel,
          reference: expectedVk,
          message: `Non-sequential ayah number: got ${aNum}, expected ${expectedAyahNum}`,
        });
      }
      expectedAyahNum = aNum + 1;

      if (a.verse_key !== expectedVk || verseKeySet.has(a.verse_key)) {
        issues.push({
          severity: 'ERROR',
          category: 'surah-content',
          file: rel,
          reference: String(a.verse_key),
          message: `Invalid or duplicate verse_key "${a.verse_key}" (expected "${expectedVk}")`,
        });
      }
      verseKeySet.add(a.verse_key);

      if (!a.arabic || !String(a.arabic).trim()) {
        issues.push({
          severity: 'ERROR',
          category: 'surah-content',
          file: rel,
          reference: expectedVk,
          message: `Empty Arabic ayah text`,
        });
      } else if (String(a.arabic).includes('\uFFFD')) {
        issues.push({
          severity: 'ERROR',
          category: 'encoding',
          file: rel,
          reference: expectedVk,
          message: `Corrupted UTF-8 replacement character (U+FFFD) in ayah Arabic text`,
        });
      }

      if (!a.translation_bn || !String(a.translation_bn).trim()) {
        stats.missingAyahTranslations++;
        issues.push({
          severity: 'WARNING',
          category: 'translation',
          file: rel,
          reference: expectedVk,
          message: `Missing Bengali ayah translation`,
        });
      } else {
        if (String(a.translation_bn).includes('\uFFFD')) {
          issues.push({
            severity: 'ERROR',
            category: 'encoding',
            file: rel,
            reference: expectedVk,
            message: `Corrupted UTF-8 replacement character (U+FFFD) in Bengali translation`,
          });
        }
        if (hasUnbalancedQuotes(a.translation_bn)) {
          stats.unbalancedQuoteTranslations++;
          issues.push({
            severity: 'WARNING',
            category: 'linguistic-review',
            file: rel,
            reference: expectedVk,
            message: `Unbalanced quote in Bengali translation: ${a.translation_bn.slice(0, 60)}`,
          });
        }
      }

      const words = Array.isArray(a.words) ? a.words : [];
      ayahWordCountMap.set(expectedVk, words.length);
      let expectedPos = 1;

      for (const w of words) {
        stats.totalWords++;
        surahWords++;
        const pos = Number(w.position);

        if (pos !== expectedPos) {
          issues.push({
            severity: 'ERROR',
            category: 'word-keys',
            file: rel,
            reference: String(w.key),
            message: `Non-sequential word position in ${expectedVk}: got ${pos}, expected ${expectedPos}`,
          });
        }
        expectedPos = pos + 1;

        if (!validateWordKey(w.key, s, aNum, pos)) {
          stats.invalidWordKeys++;
          issues.push({
            severity: 'ERROR',
            category: 'word-keys',
            file: rel,
            reference: String(w.key),
            message: `Word key "${w.key}" does not match "${s}:${aNum}:${pos}"`,
          });
        }

        if (wordKeySet.has(w.key)) {
          stats.duplicateWordKeys++;
          issues.push({
            severity: 'ERROR',
            category: 'word-keys',
            file: rel,
            reference: w.key,
            message: `Duplicate word key "${w.key}"`,
          });
        } else {
          wordKeySet.add(w.key);
          wordMetaMap.set(w.key, {
            arabic: w.arabic,
            normalized: normalizeArabicForSearch(w.arabic),
            root: w.root,
          });
        }

        if (!w.arabic || !String(w.arabic).trim()) {
          stats.missingArabicWords++;
          issues.push({
            severity: 'ERROR',
            category: 'surah-content',
            file: rel,
            reference: w.key,
            message: `Empty Arabic text for word ${w.key}`,
          });
        } else if (String(w.arabic).includes('\uFFFD')) {
          issues.push({
            severity: 'ERROR',
            category: 'encoding',
            file: rel,
            reference: w.key,
            message: `Corrupted UTF-8 replacement character (U+FFFD) in Arabic word`,
          });
        }

        const bn = String(w.meaning_bn || '').trim();
        if (!bn || bn === '—' || bn === '-') {
          stats.missingBengaliMeanings++;
          issues.push({
            severity: 'WARNING',
            category: 'translation',
            file: rel,
            reference: w.key,
            message: `Missing Bengali word meaning for ${w.key} (${w.arabic})`,
          });
        } else if (bn.includes('\uFFFD')) {
          issues.push({
            severity: 'ERROR',
            category: 'encoding',
            file: rel,
            reference: w.key,
            message: `Corrupted UTF-8 replacement character (U+FFFD) in Bengali meaning`,
          });
        }

        if (w.root && String(w.root).includes('\uFFFD')) {
          issues.push({
            severity: 'ERROR',
            category: 'encoding',
            file: rel,
            reference: w.key,
            message: `Corrupted UTF-8 replacement character (U+FFFD) in root "${w.root}"`,
          });
        }

        if (!w.root) {
          stats.rootNullTotal++;
          const wt = w.word_type || 'UNKNOWN';
          stats.rootNullByWordType[wt] = (stats.rootNullByWordType[wt] || 0) + 1;
          if (wt === 'VERB') {
            issues.push({
              severity: 'WARNING',
              category: 'linguistic-review',
              file: rel,
              reference: w.key,
              message: `Word tagged as VERB has null root (${w.arabic} — ${bn})`,
            });
          }
        }
      }
    }

    if (meta && surahWords !== Number(meta.total_words)) {
      issues.push({
        severity: 'ERROR',
        category: 'surah-content',
        file: rel,
        message: `Surah ${s} word count (${surahWords}) does not match surahs-meta.json (${meta.total_words})`,
      });
    }
  }

  stats.uniqueWordKeys = wordKeySet.size;

  if (stats.surahContentBomFiles > 0) {
    issues.push({
      severity: 'WARNING',
      category: 'encoding',
      file: 'data/surah-content/*.json',
      message: `${stats.surahContentBomFiles} surah content files contain a UTF-8 BOM (U+FEFF) prefix`,
    });
  }

  if (stats.totalAyahs !== EXPECTED_AYAHS) {
    issues.push({
      severity: 'ERROR',
      category: 'surah-content',
      file: 'data/surah-content/',
      message: `Total ayahs across all files is ${stats.totalAyahs}, expected ${EXPECTED_AYAHS}`,
    });
  }

  if (stats.totalWords !== EXPECTED_WORDS) {
    issues.push({
      severity: 'WARNING',
      category: 'surah-content',
      file: 'data/surah-content/',
      message: `Total word tokens is ${stats.totalWords} (baseline target ${EXPECTED_WORDS})`,
    });
  }

  // ---------------------------------------------------------------------------
  // 3. Validate data/lookup/frequency-index.json
  // ---------------------------------------------------------------------------
  const freqPath = path.join(dataDir, 'lookup/frequency-index.json');
  if (!fs.existsSync(freqPath)) {
    issues.push({
      severity: 'ERROR',
      category: 'frequency-index',
      file: 'data/lookup/frequency-index.json',
      message: 'Missing data/lookup/frequency-index.json',
    });
  } else {
    try {
      const { data: fi } = readJsonStrict<{
        version: number;
        totalTokens: number;
        totalUnique: number;
        entries: Array<[string, string, string, number, number, string]>;
      }>(freqPath);

      const entries = Array.isArray(fi.entries) ? fi.entries : [];
      stats.frequencyIndexEntries = entries.length;
      const seenFreqIds = new Set<string>();
      let prevFreq = Infinity;
      let badRefs = 0;
      let dupIds = 0;
      let sortErrors = 0;

      for (const entry of entries) {
        const [wid, , , freq] = entry;
        if (!wordKeySet.has(wid)) badRefs++;
        if (seenFreqIds.has(wid)) dupIds++;
        seenFreqIds.add(wid);
        const f = Number(freq || 0);
        stats.frequencyIndexTokenSum += f;
        if (f <= 0) {
          issues.push({
            severity: 'ERROR',
            category: 'frequency-index',
            file: 'data/lookup/frequency-index.json',
            reference: wid,
            message: `Non-positive frequency (${f}) for ${wid}`,
          });
        }
        if (f > prevFreq) sortErrors++;
        prevFreq = f;
      }

      if (badRefs > 0) {
        issues.push({
          severity: 'ERROR',
          category: 'frequency-index',
          file: 'data/lookup/frequency-index.json',
          message: `${badRefs} invalid word key references in frequency-index.json`,
        });
      }
      if (dupIds > 0) {
        issues.push({
          severity: 'ERROR',
          category: 'frequency-index',
          file: 'data/lookup/frequency-index.json',
          message: `${dupIds} duplicate word IDs in frequency-index.json`,
        });
      }
      if (sortErrors > 0) {
        issues.push({
          severity: 'ERROR',
          category: 'frequency-index',
          file: 'data/lookup/frequency-index.json',
          message: `${sortErrors} out-of-order frequency entries (must be descending)`,
        });
      }
      if (stats.frequencyIndexTokenSum !== stats.totalWords) {
        issues.push({
          severity: 'ERROR',
          category: 'frequency-index',
          file: 'data/lookup/frequency-index.json',
          message: `Frequency token sum (${stats.frequencyIndexTokenSum}) does not equal master total words (${stats.totalWords})`,
        });
      }
    } catch (err) {
      issues.push({
        severity: 'ERROR',
        category: 'frequency-index',
        file: 'data/lookup/frequency-index.json',
        message: `JSON parse failed: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  }

  // ---------------------------------------------------------------------------
  // 4. Validate data/lookup/exact-word.json
  // ---------------------------------------------------------------------------
  const exactPath = path.join(dataDir, 'lookup/exact-word.json');
  if (fs.existsSync(exactPath)) {
    try {
      const { data: ew } = readJsonStrict<Record<string, string[]>>(exactPath);
      const keys = Object.keys(ew);
      stats.exactWordKeys = keys.length;
      let badRefs = 0;

      for (const k of keys) {
        const refs = ew[k];
        if (!Array.isArray(refs)) {
          issues.push({
            severity: 'ERROR',
            category: 'exact-word-index',
            file: 'data/lookup/exact-word.json',
            reference: k,
            message: `Expected array of word keys for "${k}"`,
          });
          continue;
        }
        stats.exactWordRefs += refs.length;
        for (const ref of refs) {
          if (!wordKeySet.has(ref)) badRefs++;
        }
      }

      if (badRefs > 0) {
        issues.push({
          severity: 'ERROR',
          category: 'exact-word-index',
          file: 'data/lookup/exact-word.json',
          message: `${badRefs} invalid word key references in exact-word.json`,
        });
      }

      issues.push({
        severity: 'INFO',
        category: 'exact-word-index',
        file: 'data/lookup/exact-word.json',
        message: `Indexes ${stats.exactWordKeys.toLocaleString()} repeated exact words (${stats.exactWordRefs.toLocaleString()} occurrences; single-occurrence words excluded by design)`,
      });
    } catch (err) {
      issues.push({
        severity: 'ERROR',
        category: 'exact-word-index',
        file: 'data/lookup/exact-word.json',
        message: `JSON parse failed: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  } else {
    issues.push({
      severity: 'ERROR',
      category: 'exact-word-index',
      file: 'data/lookup/exact-word.json',
      message: 'Missing data/lookup/exact-word.json',
    });
  }

  // ---------------------------------------------------------------------------
  // 5. Validate data/lookup/same-root.json
  // ---------------------------------------------------------------------------
  const rootPath = path.join(dataDir, 'lookup/same-root.json');
  if (fs.existsSync(rootPath)) {
    try {
      const { data: sr } = readJsonStrict<Record<string, string[]>>(rootPath);
      const keys = Object.keys(sr);
      stats.sameRootKeys = keys.length;
      let badRefs = 0;
      let rootMismatch = 0;

      for (const rootKey of keys) {
        const refs = sr[rootKey];
        if (!Array.isArray(refs)) continue;
        stats.sameRootRefs += refs.length;
        for (const ref of refs) {
          const meta = wordMetaMap.get(ref);
          if (!meta) {
            badRefs++;
          } else if (meta.root !== rootKey) {
            rootMismatch++;
          }
        }
      }

      if (badRefs > 0) {
        issues.push({
          severity: 'ERROR',
          category: 'root-index',
          file: 'data/lookup/same-root.json',
          message: `${badRefs} invalid word key references in same-root.json`,
        });
      }
      if (rootMismatch > 0) {
        issues.push({
          severity: 'ERROR',
          category: 'root-index',
          file: 'data/lookup/same-root.json',
          message: `${rootMismatch} words in same-root.json do not match their assigned root in surah-content`,
        });
      }
    } catch (err) {
      issues.push({
        severity: 'ERROR',
        category: 'root-index',
        file: 'data/lookup/same-root.json',
        message: `JSON parse failed: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  } else {
    issues.push({
      severity: 'ERROR',
      category: 'root-index',
      file: 'data/lookup/same-root.json',
      message: 'Missing data/lookup/same-root.json',
    });
  }

  // ---------------------------------------------------------------------------
  // 6. Validate data/lookup/verb-forms.json
  // ---------------------------------------------------------------------------
  const verbPath = path.join(dataDir, 'lookup/verb-forms.json');
  if (fs.existsSync(verbPath)) {
    try {
      const { data: vf } = readJsonStrict<Record<string, Record<string, string>>>(verbPath);
      const keys = Object.keys(vf);
      stats.verbFormsEntries = keys.length;
      let badRefs = 0;
      for (const k of keys) {
        if (!wordKeySet.has(k)) badRefs++;
      }
      if (badRefs > 0) {
        issues.push({
          severity: 'ERROR',
          category: 'verb-forms',
          file: 'data/lookup/verb-forms.json',
          message: `${badRefs} invalid word key references in verb-forms.json`,
        });
      }
    } catch (err) {
      issues.push({
        severity: 'ERROR',
        category: 'verb-forms',
        file: 'data/lookup/verb-forms.json',
        message: `JSON parse failed: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  }

  // ---------------------------------------------------------------------------
  // 7. Validate data/word-summaries/1..114.json
  // ---------------------------------------------------------------------------
  let wsBadRefs = 0;
  for (let s = 1; s <= EXPECTED_SURAHS; s++) {
    const rel = `data/word-summaries/${s}.json`;
    const full = path.join(rootDir, rel);
    if (!fs.existsSync(full)) {
      issues.push({
        severity: 'ERROR',
        category: 'word-summaries',
        file: rel,
        message: `Missing word-summaries file for Surah ${s}`,
      });
      continue;
    }
    stats.wordSummariesFiles++;
    try {
      const { data: ws } = readJsonStrict<{ data?: Record<string, string> }>(full);
      const map = ws.data || (ws as unknown as Record<string, string>);
      for (const k of Object.keys(map)) {
        stats.wordSummariesEntries++;
        if (!wordKeySet.has(k)) wsBadRefs++;
      }
    } catch (err) {
      issues.push({
        severity: 'ERROR',
        category: 'word-summaries',
        file: rel,
        message: `Malformed JSON: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  }
  if (wsBadRefs > 0) {
    issues.push({
      severity: 'ERROR',
      category: 'word-summaries',
      file: 'data/word-summaries/',
      message: `${wsBadRefs} invalid word key references in word-summaries`,
    });
  }

  // ---------------------------------------------------------------------------
  // 8. Validate data/segments/001..114.json
  // ---------------------------------------------------------------------------
  for (let s = 1; s <= EXPECTED_SURAHS; s++) {
    const padded = String(s).padStart(3, '0');
    const rel = `data/segments/${padded}.json`;
    const full = path.join(rootDir, rel);
    if (!fs.existsSync(full)) {
      issues.push({
        severity: 'ERROR',
        category: 'audio-segments',
        file: rel,
        message: `Missing audio segment file for Surah ${s}`,
      });
      continue;
    }
    stats.segmentFiles++;
    try {
      const { data: segFile } = readJsonStrict<{
        surah_number: number;
        audio_url: string;
        duration?: number;
        ayah_count?: number;
        ayahs: Record<string, AyahSegmentRecord>;
      }>(full);

      if (!segFile.audio_url || !String(segFile.audio_url).startsWith('http')) {
        issues.push({
          severity: 'ERROR',
          category: 'audio-segments',
          file: rel,
          message: `Missing or invalid audio_url in ${rel}`,
        });
      }

      const ayahsObj = segFile.ayahs || {};
      const ayahKeys = Object.keys(ayahsObj);
      const meta = metaBySurah.get(s);
      if (meta && ayahKeys.length !== Number(meta.total_ayahs)) {
        issues.push({
          severity: 'ERROR',
          category: 'audio-segments',
          file: rel,
          message: `Segment ayah count (${ayahKeys.length}) does not match surahs-meta (${meta.total_ayahs})`,
        });
      }

      for (const aKey of ayahKeys) {
        stats.segmentAyahs++;
        const vk = `${s}:${aKey}`;
        const expectedW = ayahWordCountMap.get(vk);
        const segIssues = validateAyahSegments(ayahsObj[aKey], expectedW);

        for (const si of segIssues) {
          if (si.kind === 'inverted_timestamp') stats.segmentInvertedCount++;
          if (si.kind === 'overlap') stats.segmentOverlapCount++;
          issues.push({
            severity: si.severity,
            category: 'audio-segments',
            file: rel,
            reference: vk,
            message: si.message,
          });
        }
      }
    } catch (err) {
      issues.push({
        severity: 'ERROR',
        category: 'audio-segments',
        file: rel,
        message: `Malformed JSON: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  }

  // ---------------------------------------------------------------------------
  // 9. Validate data/topics-index.json (Thematic Quran Ayahs)
  // ---------------------------------------------------------------------------
  const topicsRel = 'data/topics-index.json';
  const topicsFull = path.join(rootDir, topicsRel);
  if (fs.existsSync(topicsFull)) {
    try {
      const { data: topicsDoc, hasBom } = readJsonStrict<{
        version?: number;
        topics?: Array<{ id?: string; title_bn?: string; subtitle_bn?: string; verses?: string[] }>;
      }>(topicsFull);
      if (hasBom) {
        issues.push({
          severity: 'WARNING',
          category: 'topics-index',
          file: topicsRel,
          message: 'Contains UTF-8 BOM prefix (U+FEFF)',
        });
      }
      const topicList = Array.isArray(topicsDoc.topics) ? topicsDoc.topics : [];
      const seenTopicIds = new Set<string>();
      for (const topic of topicList) {
        const tid = String(topic.id || '').trim();
        if (!tid || !topic.title_bn) {
          issues.push({
            severity: 'ERROR',
            category: 'topics-index',
            file: topicsRel,
            message: `Topic missing required id or title_bn: ${JSON.stringify(topic.id)}`,
          });
          continue;
        }
        if (seenTopicIds.has(tid)) {
          issues.push({
            severity: 'ERROR',
            category: 'topics-index',
            file: topicsRel,
            reference: tid,
            message: `Duplicate topic id "${tid}"`,
          });
        }
        seenTopicIds.add(tid);

        const seenVerses = new Set<string>();
        const verses = Array.isArray(topic.verses) ? topic.verses : [];
        if (verses.length === 0) {
          issues.push({
            severity: 'ERROR',
            category: 'topics-index',
            file: topicsRel,
            reference: tid,
            message: `Topic "${tid}" has no verses`,
          });
        }
        for (const vk of verses) {
          if (!verseKeySet.has(vk)) {
            issues.push({
              severity: 'ERROR',
              category: 'topics-index',
              file: topicsRel,
              reference: `${tid}:${vk}`,
              message: `Topic "${tid}" references non-existent verse key "${vk}"`,
            });
          }
          if (seenVerses.has(vk)) {
            issues.push({
              severity: 'WARNING',
              category: 'topics-index',
              file: topicsRel,
              reference: `${tid}:${vk}`,
              message: `Duplicate verse key "${vk}" inside topic "${tid}"`,
            });
          }
          seenVerses.add(vk);
        }
      }
    } catch (err) {
      issues.push({
        severity: 'ERROR',
        category: 'topics-index',
        file: topicsRel,
        message: `Malformed JSON: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  }

  // Tallies
  for (const issue of issues) {
    if (issue.severity === 'ERROR') stats.errorCount++;
    else if (issue.severity === 'WARNING') stats.warningCount++;
    else stats.infoCount++;
  }

  return {
    generatedAt: new Date().toISOString(),
    rootDir,
    passed: stats.errorCount === 0,
    stats,
    issues,
  };
}

export function buildDatasetManifest(report: AuditReport): DatasetManifest {
  const status: DatasetManifest['validationStatus'] =
    report.stats.errorCount > 0
      ? 'failed'
      : report.stats.warningCount > 0
        ? 'passed_with_warnings'
        : 'passed';

  return {
    datasetVersion: '1.1.0',
    generatedAt: report.generatedAt,
    validationStatus: status,
    counts: {
      surahs: report.stats.surahContentFiles,
      ayahs: report.stats.totalAyahs,
      words: report.stats.totalWords,
      frequencyIndexUnique: report.stats.frequencyIndexEntries,
      exactWordKeys: report.stats.exactWordKeys,
      sameRootKeys: report.stats.sameRootKeys,
      verbFormsEntries: report.stats.verbFormsEntries,
      wordSummariesEntries: report.stats.wordSummariesEntries,
      segmentFiles: report.stats.segmentFiles,
    },
    files: {
      surahsMeta: 'data/surahs-meta.json',
      surahContentDir: 'data/surah-content/',
      lookupDir: 'data/lookup/',
      segmentsDir: 'data/segments/',
      wordSummariesDir: 'data/word-summaries/',
    },
    validationSummary: {
      errors: report.stats.errorCount,
      warnings: report.stats.warningCount,
      info: report.stats.infoCount,
    },
  };
}

export function formatAuditReportMarkdown(report: AuditReport): string {
  const s = report.stats;
  const errors = report.issues.filter((i) => i.severity === 'ERROR');
  const warnings = report.issues.filter((i) => i.severity === 'WARNING');
  const infos = report.issues.filter((i) => i.severity === 'INFO');

  const lines: string[] = [
    '# Quran Dataset Audit Report',
    '',
    `- **Generated:** ${report.generatedAt}`,
    `- **Status:** ${report.passed ? 'PASSED (0 Blocking Errors)' : `FAILED (${s.errorCount} Errors)`}`,
    `- **Summary:** ${s.errorCount} Errors · ${s.warningCount} Warnings · ${s.infoCount} Info`,
    '',
    '## 1. Core Dataset Inventory & Statistics',
    '',
    '| Dataset | Actual | Expected / Status |',
    '|---|---:|---|',
    `| Surah Metadata (\`data/surahs-meta.json\`) | ${s.surahMetaCount} | 114 |`,
    `| Surah Content Files (\`data/surah-content/\`) | ${s.surahContentFiles} | 114 (BOM files: ${s.surahContentBomFiles}) |`,
    `| Total Ayahs | ${s.totalAyahs.toLocaleString()} | 6,236 |`,
    `| Total Word Tokens | ${s.totalWords.toLocaleString()} | 77,429 |`,
    `| Unique Word Keys | ${s.uniqueWordKeys.toLocaleString()} | Duplicates: ${s.duplicateWordKeys}, Invalid: ${s.invalidWordKeys} |`,
    `| Frequency Index (\`frequency-index.json\`) | ${s.frequencyIndexEntries.toLocaleString()} | Token sum: ${s.frequencyIndexTokenSum.toLocaleString()} |`,
    `| Exact Word Index (\`exact-word.json\`) | ${s.exactWordKeys.toLocaleString()} keys | ${s.exactWordRefs.toLocaleString()} repeated occurrences |`,
    `| Same Root Index (\`same-root.json\`) | ${s.sameRootKeys.toLocaleString()} roots | ${s.sameRootRefs.toLocaleString()} references |`,
    `| Verb Forms (\`verb-forms.json\`) | ${s.verbFormsEntries.toLocaleString()} | Valid references |`,
    `| Word Summaries (\`data/word-summaries/\`) | ${s.wordSummariesFiles} files | ${s.wordSummariesEntries.toLocaleString()} / 77,429 covered |`,
    `| Audio Segments (\`data/segments/\`) | ${s.segmentFiles} files | ${s.segmentAyahs.toLocaleString()} ayahs (Inverted: ${s.segmentInvertedCount}, Overlaps: ${s.segmentOverlapCount}) |`,
    '',
    '## 2. Linguistic & Morphology Breakdown',
    '',
    `- Missing Arabic words: **${s.missingArabicWords}**`,
    `- Missing Bengali word meanings: **${s.missingBengaliMeanings}**`,
    `- Missing Bengali ayah translations: **${s.missingAyahTranslations}**`,
    `- Unbalanced quotes in Bengali word meanings (for human review): **${s.unbalancedQuoteMeanings}**`,
    `- Unbalanced quotes in Bengali translations (for human review): **${s.unbalancedQuoteTranslations}**`,
    `- Words with \`root: null\`: **${s.rootNullTotal.toLocaleString()}** (${Object.entries(s.rootNullByWordType)
      .map(([k, v]) => `${k}: ${v.toLocaleString()}`)
      .join(', ')})`,
    '',
    `## 3. Blocking Errors (${errors.length})`,
    '',
  ];

  if (errors.length === 0) {
    lines.push('No blocking errors detected across all datasets.');
  } else {
    for (const e of errors.slice(0, 100)) {
      lines.push(`- **[${e.category}]** \`${e.file}\`${e.reference ? ` (${e.reference})` : ''}: ${e.message}`);
    }
    if (errors.length > 100) {
      lines.push(`- ...and ${errors.length - 100} additional errors.`);
    }
  }

  lines.push('', `## 4. Human-Review Warnings (${warnings.length})`, '');
  if (warnings.length === 0) {
    lines.push('No warnings detected.');
  } else {
    const byCat = new Map<string, AuditIssue[]>();
    for (const w of warnings) {
      const list = byCat.get(w.category) || [];
      list.push(w);
      byCat.set(w.category, list);
    }
    for (const [cat, list] of byCat.entries()) {
      lines.push(`### ${cat} (${list.length})`, '');
      for (const item of list.slice(0, 25)) {
        lines.push(`- \`${item.file}\`${item.reference ? ` (${item.reference})` : ''}: ${item.message}`);
      }
      if (list.length > 25) {
        lines.push(`- _...and ${list.length - 25} more in this category (kept for human linguistic review; never auto-overwritten)._`);
      }
      lines.push('');
    }
  }

  if (infos.length > 0) {
    lines.push('## 5. Informational Notes', '');
    for (const info of infos) {
      lines.push(`- \`${info.file}\`: ${info.message}`);
    }
    lines.push('');
  }

  return lines.join('\n');
}

// CLI execution
const isDirectRun =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  path.resolve(process.argv[1]).endsWith(path.join('tools', 'data-validation', 'validate-quran-data.ts'));

if (isDirectRun) {
  const args = new Set(process.argv.slice(2));
  const strict = args.has('--strict');
  const writeReport = args.has('--report');
  const writeManifest = args.has('--manifest');
  const rootDir = process.cwd();

  const report = runQuranDataAudit(rootDir);
  const { stats } = report;

  console.log('\n=== Quran Vocabulary App — Dataset Validation ===');
  console.log(
    `Surahs: ${stats.surahContentFiles}/114 | Ayahs: ${stats.totalAyahs}/6236 | Words: ${stats.totalWords} | Segments: ${stats.segmentFiles}/114`
  );
  console.log(
    `Frequency: ${stats.frequencyIndexEntries} (${stats.frequencyIndexTokenSum} tokens) | Roots: ${stats.sameRootKeys} | Verb Forms: ${stats.verbFormsEntries} | Summaries: ${stats.wordSummariesEntries}`
  );
  console.log(
    `Errors: ${stats.errorCount} | Warnings: ${stats.warningCount} | Info: ${stats.infoCount}`
  );

  if (stats.errorCount > 0) {
    console.log('\nTop Errors:');
    for (const e of report.issues.filter((i) => i.severity === 'ERROR').slice(0, 20)) {
      console.log(`  [ERROR] ${e.file}${e.reference ? ` (${e.reference})` : ''}: ${e.message}`);
    }
  }

  if (writeReport) {
    const reportPath = path.join(rootDir, 'QURAN_DATA_AUDIT_REPORT.md');
    fs.writeFileSync(reportPath, formatAuditReportMarkdown(report), 'utf8');
    console.log(`\nWrote audit report -> QURAN_DATA_AUDIT_REPORT.md`);
  }

  if (writeManifest) {
    const manifestPath = path.join(rootDir, 'data', 'dataset-manifest.json');
    fs.writeFileSync(manifestPath, `${JSON.stringify(buildDatasetManifest(report), null, 2)}\n`, 'utf8');
    console.log(`Wrote dataset manifest -> data/dataset-manifest.json`);
  }

  const shouldFail = stats.errorCount > 0 || (strict && stats.warningCount > 0);
  process.exit(shouldFail ? 1 : 0);
}
