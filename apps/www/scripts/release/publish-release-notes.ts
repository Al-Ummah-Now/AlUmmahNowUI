/**
 * Publishes or updates GitHub Release notes (`release-notes.json` + readable markdown body) for
 * AlUmmahNowUI (AUN-RELEASE-NOTES §1).
 *
 *   node --experimental-strip-types scripts/release/publish-release-notes.ts publish --tag v2026.12.12 [--result release-result.json]
 *   node --experimental-strip-types scripts/release/publish-release-notes.ts rollback --reason "..." [--tag v2026.12.12] [--target-version <uuid>] [--run-url <url>]
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildUiReleaseNotes,
  markReleaseRolledBack,
  renderReleaseMarkdown,
  UI_REPO,
  UI_REPO_URL,
  type MergedPull,
  type ReleaseDeployedItem,
  type ReleaseNotesDocument,
} from './release-notes.ts';
import { previousTag as findPreviousTag } from './release-tag.ts';

const OWNER_REPO = `Al-Ummah-Now/${UI_REPO}`;
const RELEASE_TAG_RE = /^v\d{4}\.\d{2}\.\d{2}(?:\.\d+)?$/;

function argValue(argv: string[], flag: string): string | undefined {
  const idx = argv.indexOf(flag);
  return idx >= 0 && idx + 1 < argv.length ? argv[idx + 1] : undefined;
}

function runCmd(cmd: string, args: string[], cwd: string): string {
  return execFileSync(cmd, args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 32 * 1024 * 1024,
  }).trim();
}

function listReleaseTags(cwd: string): string[] {
  return runCmd('git', ['tag', '-l', 'v*'], cwd)
    .split('\n')
    .map((s) => s.trim())
    .filter((s) => RELEASE_TAG_RE.test(s));
}

interface GhPrSummary {
  number: number;
  title: string;
  body: string | null;
  merged_at: string | null;
  user?: { login?: string } | null;
  labels?: { name?: string }[];
}

function fetchMergedPulls(cwd: string, prev: string | null, tag: string): MergedPull[] {
  const range = prev ? `${prev}..${tag}` : tag;
  const shas = runCmd('git', ['log', '--format=%H', range], cwd)
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);

  const seen = new Map<number, GhPrSummary>();
  for (const sha of shas) {
    let raw: string;
    try {
      raw = runCmd('gh', ['api', `repos/${OWNER_REPO}/commits/${sha}/pulls`], cwd);
    } catch {
      continue;
    }
    const list = JSON.parse(raw) as GhPrSummary[];
    for (const pr of list) {
      if (!pr.merged_at || seen.has(pr.number)) continue;
      seen.set(pr.number, pr);
    }
  }

  const pulls: MergedPull[] = [];
  for (const pr of [...seen.values()].sort((a, b) => a.number - b.number)) {
    let files: string[];
    try {
      files = runCmd('gh', ['api', '--paginate', `repos/${OWNER_REPO}/pulls/${pr.number}/files`, '--jq', '.[].filename'], cwd)
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);
    } catch {
      files = [];
    }
    pulls.push({
      number: pr.number,
      title: pr.title,
      body: pr.body ?? '',
      files,
      labels: (pr.labels ?? []).map((l) => l.name ?? '').filter(Boolean),
      author: pr.user?.login ?? undefined,
    });
  }
  return pulls;
}

function readDeployed(resultPath: string | undefined): ReleaseDeployedItem[] {
  if (!resultPath || !existsSync(resultPath)) return [];
  try {
    const parsed = JSON.parse(readFileSync(resultPath, 'utf8')) as {
      released?: { worker?: string; candidate?: string }[];
      worker?: string;
      candidate?: string;
    };
    if (Array.isArray(parsed.released)) {
      return parsed.released
        .filter((r): r is { worker: string; candidate: string } => Boolean(r.worker && r.candidate))
        .map((r) => ({ worker: r.worker, version: r.candidate, app: 'www' }));
    }
    if (parsed.worker && parsed.candidate) {
      return [{ worker: parsed.worker, version: parsed.candidate, app: 'www' }];
    }
  } catch {
    /* ignore malformed result */
  }
  return [];
}

function releaseExists(cwd: string, tag: string): boolean {
  try {
    runCmd('gh', ['release', 'view', tag, '-R', OWNER_REPO], cwd);
    return true;
  } catch {
    return false;
  }
}

function publishRelease(cwd: string, tag: string, resultPath: string | undefined): void {
  if (!RELEASE_TAG_RE.test(tag)) throw new Error(`Invalid release tag: ${tag}`);
  const tags = listReleaseTags(cwd);
  const prev = findPreviousTag(tags, tag);
  const pulls = fetchMergedPulls(cwd, prev, tag);
  const deployed = readDeployed(resultPath);
  const publishedAt = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');

  const notes = buildUiReleaseNotes({ tag, previousTag: prev, publishedAt, pulls, deployed });
  const markdown = renderReleaseMarkdown(notes);

  const dir = mkdtempSync(join(tmpdir(), 'ui-release-notes-'));
  try {
    const jsonPath = join(dir, 'release-notes.json');
    const bodyPath = join(dir, 'release-body.md');
    writeFileSync(jsonPath, JSON.stringify(notes, null, 2) + '\n');
    writeFileSync(bodyPath, markdown);

    if (releaseExists(cwd, tag)) {
      runCmd('gh', ['release', 'edit', tag, '-R', OWNER_REPO, '--title', tag, '--notes-file', bodyPath, '--prerelease=false'], cwd);
      runCmd('gh', ['release', 'upload', tag, jsonPath, '-R', OWNER_REPO, '--clobber'], cwd);
    } else {
      runCmd('gh', ['release', 'create', tag, jsonPath, '-R', OWNER_REPO, '--verify-tag', '--title', tag, '--notes-file', bodyPath], cwd);
    }
    process.stdout.write(`Published release notes for ${UI_REPO} ${tag}\n`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function latestProductionReleaseTag(cwd: string): string | null {
  try {
    const raw = runCmd('gh', ['release', 'list', '-R', OWNER_REPO, '--exclude-drafts', '--exclude-pre-releases', '--limit', '20', '--json', 'tagName'], cwd);
    const list = JSON.parse(raw) as { tagName: string }[];
    return list.find((r) => RELEASE_TAG_RE.test(r.tagName))?.tagName ?? null;
  } catch {
    return null;
  }
}

function rollbackRelease(cwd: string, opts: { tag?: string; reason: string; actor?: string; targetVersion?: string; runUrl?: string }): void {
  const tag = opts.tag && RELEASE_TAG_RE.test(opts.tag) ? opts.tag : latestProductionReleaseTag(cwd);
  if (!tag) {
    process.stdout.write(`No production GitHub release found for ${UI_REPO}; skipping release-notes rollback marker.\n`);
    return;
  }

  const dir = mkdtempSync(join(tmpdir(), 'ui-release-rollback-'));
  try {
    const jsonPath = join(dir, 'release-notes.json');
    let notes: ReleaseNotesDocument;
    try {
      runCmd('gh', ['release', 'download', tag, '-R', OWNER_REPO, '-p', 'release-notes.json', '-D', dir, '--clobber'], cwd);
      notes = JSON.parse(readFileSync(jsonPath, 'utf8')) as ReleaseNotesDocument;
    } catch {
      notes = {
        schema: 1,
        repo: UI_REPO,
        tag,
        publishedAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
        previousTag: null,
        compareUrl: `${UI_REPO_URL}/tree/${tag}`,
        products: [
          {
            product: 'www',
            summary: { en: 'This release was rolled back.', ar: 'تم التراجع عن هذا الإصدار.' },
            highlights: [],
            technical: [],
            migrations: [],
            deployed: [],
          },
        ],
      };
    }

    const updated = markReleaseRolledBack(notes, {
      at: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
      reason: opts.reason,
      actor: opts.actor,
      targetVersion: opts.targetVersion,
      runUrl: opts.runUrl,
    });
    const bodyPath = join(dir, 'release-body.md');
    writeFileSync(jsonPath, JSON.stringify(updated, null, 2) + '\n');
    writeFileSync(bodyPath, renderReleaseMarkdown(updated));

    runCmd('gh', ['release', 'edit', tag, '-R', OWNER_REPO, '--notes-file', bodyPath], cwd);
    runCmd('gh', ['release', 'upload', tag, jsonPath, '-R', OWNER_REPO, '--clobber'], cwd);
    process.stdout.write(`Marked ${UI_REPO} ${tag} as rolled back.\n`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const isMain = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(new URL(import.meta.url)));
if (isMain) {
  const argv = process.argv.slice(2);
  const cmd = argv[0];
  const root = resolve(fileURLToPath(new URL('../../../..', import.meta.url)));
  if (cmd === 'publish') {
    const tag = argValue(argv, '--tag');
    if (!tag) throw new Error('--tag is required');
    publishRelease(root, tag, argValue(argv, '--result'));
  } else if (cmd === 'rollback') {
    rollbackRelease(root, {
      tag: argValue(argv, '--tag'),
      reason: argValue(argv, '--reason') ?? 'manual rollback',
      actor: argValue(argv, '--actor') ?? process.env.GITHUB_ACTOR,
      targetVersion: argValue(argv, '--target-version'),
      runUrl: argValue(argv, '--run-url'),
    });
  } else {
    throw new Error('Usage: publish-release-notes.ts publish|rollback ...');
  }
}
