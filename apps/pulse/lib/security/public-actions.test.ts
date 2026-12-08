import { globSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { APP_ROOT, exportedActions, isServerActionModule, moduleGraph } from './action-graph';

/**
 * Next.js runs a server action owned by the requested page's module graph
 * directly on that page, without forwarding through `proxy.ts`. The root
 * layout is in every page's graph, so its actions are reachable by an
 * anonymous POST to a public page such as `/review/<token>`.
 */
const ROOT_ENTRIES = ['app/layout.tsx', 'components/shell.tsx'];

/**
 * Actions an anonymous visitor may run. Neither reads internal data.
 * - signOut ends the caller's own session (a no-op when signed out).
 * - signInWithGoogle is the public sign-in form's action: it only starts the
 *   OAuth flow for the caller, and a guard would make signing in impossible.
 */
const ANONYMOUS_OK = new Set(['app/auth/actions.ts#signOut', 'app/auth/actions.ts#signInWithGoogle']);

function serverActions(entries: string[]) {
  const out: Array<{ id: string; file: string; line: number; firstStatement: string }> = [];
  for (const [file, src] of moduleGraph(entries)) {
    if (!isServerActionModule(src)) continue;
    for (const a of exportedActions(src)) out.push({ id: `${file}#${a.name}`, file, ...a });
  }
  return out;
}

/** Files in the graph of `entries` whose module carries `'use server'`. */
function actionModules(entries: string[]): string[] {
  return [...moduleGraph(entries)]
    .filter(([, src]) => isServerActionModule(src))
    .map(([file]) => file)
    .sort();
}

/**
 * The export scanner only sees `export async function`. Pinning a module
 * whole means every `export` keyword in it must be one of those, so an
 * `export { a, b }` or `export const` form fails here instead of slipping by.
 */
function exportCounts(file: string): { exports: number; asyncFunctions: number } {
  const src = moduleGraph([file]).get(file) as string;
  return {
    exports: (src.match(/\bexport\b/g) ?? []).length,
    asyncFunctions: exportedActions(src).length,
  };
}

const AUTH_ACTIONS = 'app/auth/actions.ts';

describe('server actions reachable from the root layout', () => {
  const actions = serverActions(ROOT_ENTRIES);

  // Pinned per module, not per exported name, like the review page below.
  it('come from exactly one module: the auth actions', () => {
    expect(actionModules(ROOT_ENTRIES)).toEqual([AUTH_ACTIONS]);
  });

  it('the auth actions module exports only async functions', () => {
    expect(exportCounts(AUTH_ACTIONS)).toEqual({ exports: 2, asyncFunctions: 2 });
  });

  it('are exactly the known set', () => {
    expect(actions.map((a) => a.id).sort()).toEqual([
      'app/auth/actions.ts#signInWithGoogle',
      'app/auth/actions.ts#signOut',
    ]);
  });

  it('call requireUser() first unless anonymous use is harmless', () => {
    const unguarded = actions
      .filter((a) => !ANONYMOUS_OK.has(a.id))
      .filter((a) => a.firstStatement !== 'await requireUser();')
      .map((a) => `${a.file}:${a.line} ${a.id}`);
    expect(unguarded).toEqual([]);
  });
});

describe('the public sign-in page', () => {
  const entries = ['app/sign-in/page.tsx'];

  it('reaches exactly one module holding server actions: the auth actions', () => {
    expect(actionModules(entries)).toEqual([AUTH_ACTIONS]);
  });

  it('exposes only the two anonymous-safe actions', () => {
    expect(serverActions(entries).map((a) => a.id).sort()).toEqual([...ANONYMOUS_OK].sort());
  });
});

const VERDICT_ACTION_MODULE = 'lib/social/review-verdict-action.ts';

/**
 * Every file Next.js treats as a route root under `/review`. A new layout,
 * template, loading, not-found, default or route file joins the public
 * graph, so the pins below must see it.
 */
const REVIEW_ROOT_GLOB = 'app/review/**/{page,layout,template,loading,not-found,error,default,route}.{ts,tsx}';

function reviewRoots(cwd = APP_ROOT): string[] {
  return globSync(REVIEW_ROOT_GLOB, { cwd }).sort();
}

describe('the public review routes', () => {
  const roots = reviewRoots();
  const graph = moduleGraph(roots);

  // A new route file under app/review changes this list, which forces a
  // reviewer to look at what that file reaches before updating it.
  it('are exactly the known route files', () => {
    expect(roots).toEqual([
      'app/review/[token]/archive/page.tsx',
      'app/review/[token]/page.tsx',
      'app/review/error.tsx',
    ]);
  });

  // Checked per module, not per exported name: the export scanner misses
  // `export { a, b }` and `export const` forms, so a module is pinned whole.
  it('reach exactly one module holding server actions: the verdict action', () => {
    expect(actionModules(roots)).toEqual([VERDICT_ACTION_MODULE]);
  });

  it('expose exactly submitReviewVerdict', () => {
    const ids = serverActions(roots).map((a) => a.id);
    expect(ids).toEqual([`${VERDICT_ACTION_MODULE}#submitReviewVerdict`]);
    // No other export of any form: one `export` keyword in the whole module.
    expect(exportCounts(VERDICT_ACTION_MODULE)).toEqual({ exports: 1, asyncFunctions: 1 });
    const src = graph.get(VERDICT_ACTION_MODULE) as string;
    expect(src).toMatch(/^export async function submitReviewVerdict\(/m);
  });

  it('the verdict action authorizes by token alone and never reaches internal actions', () => {
    const actionGraph = moduleGraph([VERDICT_ACTION_MODULE]);
    expect([...actionGraph.keys()]).not.toContain('lib/social/review-actions.ts');
    expect([...actionGraph.keys()]).not.toContain('lib/session.ts');
    expect(actionModules([VERDICT_ACTION_MODULE])).toEqual([VERDICT_ACTION_MODULE]);
  });

  it('archive imports no module holding server actions', () => {
    expect(actionModules(['app/review/[token]/archive/page.tsx'])).toEqual([]);
  });

  it('error boundary imports only pure modules', () => {
    expect([...moduleGraph(['app/review/error.tsx']).keys()].sort()).toEqual([
      'app/review/_link-status.tsx',
      'app/review/error.tsx',
      'components/brand-mark.tsx',
      'lib/social/review-messages.ts',
    ]);
  });

  it('import no internal chrome', () => {
    const chrome = [
      'components/shell.tsx',
      'components/top-bar.tsx',
      'components/command-palette.tsx',
      'components/quick-task-form.tsx',
      'components/health-footer.tsx',
    ];
    expect([...graph.keys()].filter((f) => chrome.includes(f))).toEqual([]);
  });
});

describe('reviewRoots', () => {
  it('picks up every kind of route file at any depth, and nothing else', () => {
    const dir = mkdtempSync(join(tmpdir(), 'review-roots-'));
    try {
      const files = [
        'app/review/layout.tsx',
        'app/review/template.tsx',
        'app/review/loading.tsx',
        'app/review/not-found.tsx',
        'app/review/default.tsx',
        'app/review/[token]/route.ts',
        'app/review/[token]/nested/page.tsx',
        'app/review/_helper.tsx',
        'app/review/[token]/verdict-form.tsx',
        'app/other/page.tsx',
      ];
      for (const f of files) {
        mkdirSync(join(dir, dirname(f)), { recursive: true });
        writeFileSync(join(dir, f), '');
      }
      expect(reviewRoots(dir)).toEqual([
        'app/review/[token]/nested/page.tsx',
        'app/review/[token]/route.ts',
        'app/review/default.tsx',
        'app/review/layout.tsx',
        'app/review/loading.tsx',
        'app/review/not-found.tsx',
        'app/review/template.tsx',
      ]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('exportedActions', () => {
  it('reads the first statement past a braced return type', () => {
    const src = `'use server';\nexport async function f(a: { x: number }): Promise<{ ok: true }> {\n  await requireUser();\n  return { ok: true };\n}\n`;
    expect(exportedActions(src)).toEqual([{ name: 'f', line: 2, firstStatement: 'await requireUser();' }]);
  });
});
