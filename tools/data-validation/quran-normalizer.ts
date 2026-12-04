export interface BomStripResult {
  content: string;
  hasBom: boolean;
}

export type SegmentTuple = [wordPosition: number, startMs: number, endMs: number];

export interface AyahSegmentRecord {
  segments: SegmentTuple[];
  duration_sec?: number;
  duration_ms?: number;
  timestamp_from?: number;
  timestamp_to?: number;
}

export interface SegmentIssue {
  kind: 'inverted_timestamp' | 'negative_timestamp' | 'invalid_word_index' | 'overlap';
  severity: 'ERROR' | 'WARNING';
  index: number;
  segment: SegmentTuple;
  message: string;
}

/**
 * Strips a leading UTF-8 BOM (U+FEFF) if present without mutating JSON content.
 */
export function stripUtf8Bom(raw: string): BomStripResult {
  if (raw.length > 0 && raw.charCodeAt(0) === 0xfeff) {
    return { content: raw.slice(1), hasBom: true };
  }
  return { content: raw, hasBom: false };
}

/**
 * Removes Arabic diacritics, Quranic annotation marks, and tatweel.
 * Use ONLY for search/matching keys — NEVER overwrite Uthmani display text.
 */
export function stripArabicDiacritics(text: string): string {
  return String(text || '')
    .normalize('NFC')
    .replace(/\u0640/g, '') // Tatweel / Kashida
    .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/g, '');
}

/**
 * Produces a normalized Arabic search key for diacritic-insensitive matching.
 * Preserves original Uthmani strings untouched by returning a separate string.
 */
export function normalizeArabicForSearch(text: string): string {
  return stripArabicDiacritics(text)
    .replace(/[\u0622\u0623\u0625\u0671]/g, '\u0627') // Alef variations -> Alef
    .replace(/\u0649/g, '\u064A') // Alef Maksura -> Ya
    .replace(/\u0629/g, '\u0647') // Ta Marbuta -> Ha
    .replace(/\u0624/g, '\u0648') // Waw with Hamza -> Waw
    .replace(/\u0626/g, '\u064A') // Ya with Hamza -> Ya
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Validates that a word key strictly matches the SURAH:AYAH:WORD_POSITION standard.
 */
export function validateWordKey(
  key: string,
  surah: number,
  ayah: number,
  position: number
): boolean {
  const expected = `${surah}:${ayah}:${position}`;
  return String(key) === expected && /^\d+:\d+:\d+$/.test(String(key));
}

/**
 * Detects unbalanced ASCII double quotes (e.g., stray `"নেই`) for human linguistic review.
 */
export function hasUnbalancedQuotes(text: string): boolean {
  const matches = String(text || '').match(/"/g);
  return Boolean(matches && matches.length % 2 !== 0);
}

/**
 * Validates timing tuples inside a single Ayah audio segment record.
 */
export function validateAyahSegments(
  ayahRecord: AyahSegmentRecord,
  expectedWordCount?: number,
  overlapToleranceMs = 50
): SegmentIssue[] {
  const issues: SegmentIssue[] = [];
  const segs = Array.isArray(ayahRecord?.segments) ? ayahRecord.segments : [];
  let prevEnd: number | null = null;

  for (let i = 0; i < segs.length; i++) {
    const seg = segs[i];
    if (!Array.isArray(seg) || seg.length < 3) {
      issues.push({
        kind: 'negative_timestamp',
        severity: 'ERROR',
        index: i,
        segment: seg as SegmentTuple,
        message: `Malformed segment tuple at index ${i}`,
      });
      continue;
    }

    const [wordPos, startMs, endMs] = seg;

    if (
      typeof startMs !== 'number' ||
      typeof endMs !== 'number' ||
      !Number.isFinite(startMs) ||
      !Number.isFinite(endMs) ||
      startMs < 0 ||
      endMs < 0
    ) {
      issues.push({
        kind: 'negative_timestamp',
        severity: 'ERROR',
        index: i,
        segment: seg,
        message: `Invalid or negative timestamp [${startMs}, ${endMs}] at index ${i}`,
      });
    } else if (endMs < startMs) {
      issues.push({
        kind: 'inverted_timestamp',
        severity: 'ERROR',
        index: i,
        segment: seg,
        message: `Inverted timestamp end (${endMs}) < start (${startMs}) for word #${wordPos}`,
      });
    }

    if (
      typeof wordPos !== 'number' ||
      !Number.isInteger(wordPos) ||
      wordPos < 1 ||
      (typeof expectedWordCount === 'number' && expectedWordCount > 0 && wordPos > expectedWordCount)
    ) {
      issues.push({
        kind: 'invalid_word_index',
        severity: 'ERROR',
        index: i,
        segment: seg,
        message: `Word position ${wordPos} out of bounds (expected 1..${expectedWordCount ?? '?'})`,
      });
    }

    if (prevEnd !== null && typeof startMs === 'number' && prevEnd > startMs + overlapToleranceMs) {
      issues.push({
        kind: 'overlap',
        severity: 'WARNING',
        index: i,
        segment: seg,
        message: `Overlap of ${prevEnd - startMs}ms between index ${i - 1} (end ${prevEnd}) and index ${i} (start ${startMs})`,
      });
    }

    if (typeof endMs === 'number' && Number.isFinite(endMs)) {
      prevEnd = endMs;
    }
  }

  return issues;
}

/**
 * Pure repair helper for inverted timestamps (end < start) in an Ayah's segments.
 * Handles three real-world alignment artifacts cleanly without altering valid timings:
 *  1) First segment starts after its own end (and after segment[1].start): anchors start to ayah.timestamp_from.
 *  2) Duplicate consecutive word tuple with negative tail: clamps previous segment's end to next segment's start and drops the zero/negative duplicate.
 *  3) Mid-ayah boundary overshoot where prev.end overshot next.start: re-anchors boundary smoothly so all segments satisfy start <= end monotonically.
 */
export function repairInvertedAyahSegments(ayahRecord: AyahSegmentRecord): {
  repaired: AyahSegmentRecord;
  changes: number;
} {
  const segs: SegmentTuple[] = (ayahRecord.segments || []).map(
    (s) => [s[0], s[1], s[2]] as SegmentTuple
  );
  let changes = 0;

  for (let i = 0; i < segs.length; i++) {
    const cur = segs[i];
    if (!cur || cur[2] >= cur[1]) continue;

    const prev = i > 0 ? segs[i - 1] : null;
    const next = i + 1 < segs.length ? segs[i + 1] : null;

    // Pattern 1: First segment of ayah has start > end while timestamp_from <= end
    if (i === 0 && typeof ayahRecord.timestamp_from === 'number' && ayahRecord.timestamp_from <= cur[2]) {
      cur[1] = ayahRecord.timestamp_from;
      changes++;
      continue;
    }

    // Pattern 2: Duplicate negative-duration tail for the same word immediately after prev
    if (prev && prev[0] === cur[0] && prev[1] <= cur[2]) {
      prev[2] = cur[2];
      segs.splice(i, 1);
      i--;
      changes++;
      continue;
    }

    // Pattern 3: Mid-ayah overshoot where prev.end > next.start (so cur has [overshotEnd, nextStart])
    if (prev && next && prev[1] < next[2]) {
      const targetStart = Math.min(cur[1], cur[2]);
      const targetEnd = Math.max(cur[1], cur[2]);
      const safeStart = Math.max(prev[1], targetStart);
      const safeEnd = Math.min(next[2], Math.max(safeStart, targetEnd));

      if (prev[1] < safeStart) {
        prev[2] = safeStart;
        cur[1] = safeStart;
        cur[2] = safeEnd;
        if (next[1] < safeEnd) {
          next[1] = safeEnd;
        }
      } else {
        // Divide interval [prev[1], next[2]] evenly between prev, cur, and next
        const span = next[2] - prev[1];
        const split1 = prev[1] + Math.floor(span / 3);
        const split2 = prev[1] + Math.floor((span * 2) / 3);
        prev[2] = split1;
        cur[1] = split1;
        cur[2] = split2;
        next[1] = split2;
      }
      changes++;
      continue;
    }

    // Fallback: swap inverted bounds
    const lo = Math.min(cur[1], cur[2]);
    const hi = Math.max(cur[1], cur[2]);
    cur[1] = lo;
    cur[2] = hi;
    changes++;
  }

  return {
    repaired: { ...ayahRecord, segments: segs },
    changes,
  };
}
