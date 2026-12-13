/**
 * Release notes generator for AlUmmahNowUI (`www.alummahnow.net`, AUN-RELEASE-NOTES §1).
 *
 * Produces schema-v1 `release-notes.json` (product `"www"`) and readable GitHub Release markdown
 * from merged PRs between `previousTag` and `tag`, enforcing Arabic rules («مرئي», Eastern Arabic
 * digits, no Latin/ASCII digits/«·») and redacting security fixes to plain wording.
 */

export type ReleaseProduct = 'www';
export type HighlightKind = 'new' | 'improved' | 'fixed' | 'security';
export type ReleaseStatus = 'live' | 'rolled-back' | 'superseded';

export interface LocalizedText {
  en: string;
  ar: string;
}

export interface ReleaseHighlight {
  en: string;
  ar: string;
  kind: HighlightKind;
}

export interface ReleaseTechnicalItem {
  pr: number;
  title: string;
  url: string;
  area: string;
}

export interface ReleaseDeployedItem {
  worker: string;
  version: string;
  app?: string;
}

export interface ReleaseProductNotes {
  product: ReleaseProduct;
  summary: LocalizedText;
  highlights: ReleaseHighlight[];
  technical: ReleaseTechnicalItem[];
  migrations: string[];
  deployed: ReleaseDeployedItem[];
}

export interface ReleaseRollbackInfo {
  at: string;
  reason?: string;
  actor?: string;
  targetVersion?: string;
  runUrl?: string;
}

export interface ReleaseNotesDocument {
  schema: 1;
  repo: string;
  tag: string;
  publishedAt: string;
  previousTag: string | null;
  compareUrl: string;
  status?: ReleaseStatus;
  rollbackUrl?: string;
  rollback?: ReleaseRollbackInfo;
  products: ReleaseProductNotes[];
}

export interface MergedPull {
  number: number;
  title: string;
  body: string;
  files: string[];
  labels?: string[];
  security?: boolean;
  author?: string;
}

export const UI_REPO = 'AlUmmahNowUI';
export const UI_REPO_URL = `https://github.com/Al-Ummah-Now/${UI_REPO}`;

const DEPENDABOT_RE = /^(?:app\/)?dependabot(?:\[bot\])?$/i;

export function isDependabotAuthor(author: string | undefined | null): boolean {
  return Boolean(author && DEPENDABOT_RE.test(author.trim()));
}

/** Strip HTML comments (such as PR template guidance) before parsing Release note lines. */
export function stripHtmlComments(raw: string): string {
  let s = raw;
  for (;;) {
    const start = s.indexOf('<!--');
    if (start < 0) break;
    const end = s.indexOf('-->', start + 4);
    if (end < 0) {
      s = s.slice(0, start);
      break;
    }
    s = s.slice(0, start) + s.slice(end + 3);
  }
  return s;
}

export type ParsedPrReleaseNote =
  | { kind: 'none' }
  | { kind: 'note'; en: string; ar: string }
  | { kind: 'missing'; en?: string; ar?: string };

export function parseReleaseNoteLines(rawBody: string): ParsedPrReleaseNote {
  const body = stripHtmlComments(rawBody || '');
  const enRaw =
    body.match(/^[ \t]*Release note\s*\(en\):\s*(.+)$/im)?.[1]?.trim() ??
    body.match(/^[ \t]*Release note:\s*(.+)$/im)?.[1]?.trim() ??
    '';
  if (/^none$/i.test(enRaw)) {
    return { kind: 'none' };
  }
  const arRaw = body.match(/^[ \t]*Release note\s*\(ar\):\s*(.+)$/im)?.[1]?.trim() ?? '';
  if (enRaw && arRaw) {
    return { kind: 'note', en: enRaw, ar: arRaw };
  }
  return { kind: 'missing', ...(enRaw ? { en: enRaw } : {}), ...(arRaw ? { ar: arRaw } : {}) };
}

const EASTERN_DIGITS = '٠١٢٣٤٥٦٧٨٩';

export function toArabicDigits(n: number): string {
  return String(Math.trunc(n)).replace(/\d/g, (d) => EASTERN_DIGITS[Number(d)] ?? d);
}

export function arabicChangeCount(n: number): string {
  const mod100 = n % 100;
  if (n === 1) return 'تغيير واحد';
  if (n === 2) return 'تغييران';
  if (mod100 >= 3 && mod100 <= 10) return `${toArabicDigits(n)} تغييرات`;
  if (mod100 >= 11 && mod100 <= 99) return `${toArabicDigits(n)} تغييرًا`;
  return `${toArabicDigits(n)} تغيير`;
}

export function classifyUiPath(rawPath: string): { product: ReleaseProduct; area: string }[] {
  const path = rawPath.replace(/^\/+/, '');
  if (path.startsWith('apps/www/')) return [{ product: 'www', area: 'www' }];
  if (path.startsWith('packages/')) {
    const pkg = path.split('/')[1] || 'shared';
    return [{ product: 'www', area: `packages/${pkg}` }];
  }
  if (path.startsWith('apps/sites/') || path.startsWith('apps/dev/')) {
    // Non-www monorepo apps do not ship into the public www Worker
    return [];
  }
  return [{ product: 'www', area: 'shared' }];
}

const SECURITY_TITLE_RE = /^(?:sec|security)(?:\([^)]*\))?!?:/i;
const SECURITY_LABEL_RE = /\bsecurity\b/i;

export function isSecurityPull(pull: MergedPull): boolean {
  if (pull.security) return true;
  if (SECURITY_TITLE_RE.test(pull.title.trim())) return true;
  if (pull.labels?.some((l) => SECURITY_LABEL_RE.test(l))) return true;
  return false;
}

const FALLBACK_COPY: Record<HighlightKind, LocalizedText> = {
  new: { en: 'New features are available.', ar: 'تتوفر مزايا جديدة.' },
  improved: { en: 'This update includes improvements.', ar: 'يتضمن هذا التحديث تحسينات.' },
  fixed: { en: 'This update fixes issues.', ar: 'يعالج هذا التحديث بعض المشكلات.' },
  security: { en: 'Security fix', ar: 'إصلاح أمني' },
};

export function cleanEnglishNote(raw: string): string {
  let s = raw
    .replace(/^\w+(?:\([^)]*\))?!?:\s*/, '')
    .replace(/\s*\(#\d+\)/g, '')
    .replace(/\b[A-Za-z]+#\d+\b/g, '')
    .replace(/#\d+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!s) return '';
  s = s.charAt(0).toUpperCase() + s.slice(1);
  if (!/[.!?]$/.test(s)) s += '.';
  return s;
}

export function isValidArabicSentence(text: string): boolean {
  const s = text.trim();
  if (!s) return false;
  if (!/[\u0600-\u06FF]/.test(s)) return false;
  if (/[A-Za-z0-9·]/.test(s)) return false;
  if (/فيديو/.test(s)) return false;
  return true;
}

interface CandidateHighlight {
  highlight: ReleaseHighlight;
  curated: boolean;
}

const KIND_PRIORITY: Record<HighlightKind, number> = {
  new: 0,
  improved: 1,
  fixed: 2,
  security: 3,
};

export function highlightFromPull(pull: MergedPull): ReleaseHighlight | null {
  return candidateHighlightFromPull(pull)?.highlight ?? null;
}

function candidateHighlightFromPull(pull: MergedPull): CandidateHighlight | null {
  if (isSecurityPull(pull)) {
    return { highlight: { en: FALLBACK_COPY.security.en, ar: FALLBACK_COPY.security.ar, kind: 'security' }, curated: true };
  }
  if (isDependabotAuthor(pull.author)) {
    return null;
  }
  const parsed = parseReleaseNoteLines(pull.body);
  if (parsed.kind === 'none') {
    return null;
  }

  const kind: HighlightKind = /^feat(?:\([^)]*\))?!?:/i.test(pull.title.trim())
    ? 'new'
    : /^fix(?:\([^)]*\))?!?:/i.test(pull.title.trim())
      ? 'fixed'
      : 'improved';

  if (parsed.kind === 'note') {
    const en = cleanEnglishNote(parsed.en);
    if (en && isValidArabicSentence(parsed.ar)) {
      return { highlight: { en, ar: parsed.ar.trim(), kind }, curated: true };
    }
  }

  const enFallback = cleanEnglishNote(parsed.kind === 'missing' && parsed.en ? parsed.en : pull.title) || FALLBACK_COPY[kind].en;
  const arFallback = parsed.kind === 'missing' && parsed.ar && isValidArabicSentence(parsed.ar) ? parsed.ar.trim() : FALLBACK_COPY[kind].ar;
  return { highlight: { en: enFallback, ar: arFallback, kind }, curated: false };
}

function dedupeHighlights(items: ReleaseHighlight[]): ReleaseHighlight[] {
  const seen = new Set<string>();
  const out: ReleaseHighlight[] = [];
  for (const item of items) {
    const key = `${item.kind}:${item.en.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

function selectHighlights(candidates: CandidateHighlight[]): ReleaseHighlight[] {
  const curated = candidates.filter((c) => c.curated).map((c) => c.highlight);
  // Never mix generic fallback sentences when curated user-facing notes exist
  const chosen = curated.length > 0 ? curated : candidates.map((c) => c.highlight);
  const sorted = [...chosen].sort((a, b) => KIND_PRIORITY[a.kind] - KIND_PRIORITY[b.kind]);
  return dedupeHighlights(sorted);
}

function summarize(highlights: ReleaseHighlight[]): LocalizedText {
  if (highlights.length === 0) {
    return {
      en: 'Maintenance update for the public site.',
      ar: 'تحديث صيانة للموقع العام.',
    };
  }
  if (highlights.length === 1) {
    return { en: highlights[0]!.en, ar: highlights[0]!.ar };
  }
  const lead = highlights.find((h) => h.kind === 'new') ?? highlights.find((h) => h.kind !== 'security') ?? highlights[0]!;
  const second = highlights.find((h) => h !== lead && h.kind !== 'security');
  if (second && highlights.length === 2) {
    return {
      en: `${lead.en} ${second.en}`,
      ar: `${lead.ar} ${second.ar}`,
    };
  }
  const enSuffix = `This release includes ${highlights.length} updates for the public site.`;
  const arSuffix =
    highlights.length === 2
      ? 'يتضمن هذا الإصدار تحديثين في الموقع العام.'
      : `يتضمن هذا الإصدار ${arabicChangeCount(highlights.length)} في الموقع العام.`;
  return { en: `${lead.en} ${enSuffix}`, ar: `${lead.ar} ${arSuffix}` };
}

export function buildUiReleaseNotes(input: {
  tag: string;
  previousTag: string | null;
  publishedAt: string;
  pulls: MergedPull[];
  deployed: ReleaseDeployedItem[];
}): ReleaseNotesDocument {
  const technical: ReleaseTechnicalItem[] = [];
  const candidates: CandidateHighlight[] = [];

  for (const pull of input.pulls) {
    const files = pull.files.length ? pull.files : ['apps/www/'];
    const areas = [...new Set(files.flatMap(classifyUiPath).map((m) => m.area))];
    if (!areas.length) continue;
    const security = isSecurityPull(pull);
    technical.push({
      pr: pull.number,
      title: security ? FALLBACK_COPY.security.en : pull.title.trim(),
      url: `${UI_REPO_URL}/pull/${pull.number}`,
      area: areas.join(', '),
    });
    const candidate = candidateHighlightFromPull(pull);
    if (candidate) candidates.push(candidate);
  }

  const highlights = selectHighlights(candidates);

  return {
    schema: 1,
    repo: UI_REPO,
    tag: input.tag,
    publishedAt: input.publishedAt,
    previousTag: input.previousTag,
    compareUrl: input.previousTag ? `${UI_REPO_URL}/compare/${input.previousTag}...${input.tag}` : `${UI_REPO_URL}/tree/${input.tag}`,
    status: 'live',
    products: [
      {
        product: 'www',
        summary: summarize(highlights),
        highlights,
        technical,
        migrations: [],
        deployed: input.deployed,
      },
    ],
  };
}

export function markReleaseRolledBack(notes: ReleaseNotesDocument, info: ReleaseRollbackInfo): ReleaseNotesDocument {
  return {
    ...notes,
    status: 'rolled-back',
    rollbackUrl: info.runUrl ?? notes.rollbackUrl,
    rollback: { ...info },
  };
}

const escapeMd = (value: string): string =>
  value
    .replace(/[\r\n]+/g, ' ')
    .replace(/[&<>]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[ch] ?? ch)
    .replace(/[\\[\]()`*_@]/g, '\\$&');

export function renderReleaseMarkdown(notes: ReleaseNotesDocument): string {
  const statusLabel = notes.status === 'rolled-back' ? '**Rolled back**' : notes.status === 'superseded' ? '**Superseded**' : '**Live**';
  const lines: string[] = [statusLabel];
  if (notes.status === 'rolled-back' && notes.rollback?.reason) {
    lines.push(`Rollback reason: ${escapeMd(notes.rollback.reason)}`);
  }
  if (notes.rollbackUrl) lines.push(`[Rollback run](${notes.rollbackUrl})`);
  lines.push(`[Compare changes](${notes.compareUrl})`);

  for (const product of notes.products) {
    lines.push('', '## Site (www)', '', escapeMd(product.summary.en), '', escapeMd(product.summary.ar));
    if (product.highlights.length) {
      lines.push('');
      for (const item of product.highlights) {
        lines.push(`- [${item.kind}] ${escapeMd(item.en)} / ${escapeMd(item.ar)}`);
      }
    }
    lines.push('', '### Technical details', '');
    if (product.technical.length) {
      for (const item of product.technical) {
        lines.push(`- [#${item.pr}](${item.url}) ${escapeMd(item.title)} (${escapeMd(item.area)})`);
      }
    } else {
      lines.push('- No pull requests listed in this range.');
    }
    for (const dep of product.deployed) {
      lines.push(`- Deployed ${escapeMd(dep.worker)}: \`${dep.version.replace(/`/g, '')}\``);
    }
  }
  return lines.join('\n') + '\n';
}
