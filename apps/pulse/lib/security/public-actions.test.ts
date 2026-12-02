import { describe, expect, it } from 'vitest';
import { exportedActions, isServerActionModule, moduleGraph } from './action-graph';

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

describe('server actions reachable from the root layout', () => {
  const actions = serverActions(ROOT_ENTRIES);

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

const VERDICT_ACTION_MODULE = 'lib/social/review-verdict-action.ts';

describe('the public review page', () => {
  const graph = moduleGraph(['app/review/[token]/page.tsx', 'app/review/error.tsx']);

  // Checked per module, not per exported name: the export scanner misses
  // `export { a, b }` and `export const` forms, so a module is pinned whole.
  it('reaches exactly one module holding server actions: the verdict action', () => {
    const owners = [...graph].filter(([, src]) => isServerActionModule(src)).map(([file]) => file);
    expect(owners).toEqual([VERDICT_ACTION_MODULE]);
  });

  it('exposes exactly submitReviewVerdict', () => {
    const ids = serverActions(['app/review/[token]/page.tsx', 'app/review/error.tsx']).map((a) => a.id);
    expect(ids).toEqual([`${VERDICT_ACTION_MODULE}#submitReviewVerdict`]);
    // No other export of any form: one `export` keyword in the whole module.
    const src = graph.get(VERDICT_ACTION_MODULE) as string;
    expect(src.match(/\bexport\b/g)).toEqual(['export']);
    expect(src).toMatch(/^export async function submitReviewVerdict\(/m);
  });

  it('the verdict action authorizes by token alone and never reaches internal actions', () => {
    const actionGraph = moduleGraph([VERDICT_ACTION_MODULE]);
    expect([...actionGraph.keys()]).not.toContain('lib/social/review-actions.ts');
    expect([...actionGraph.keys()]).not.toContain('lib/session.ts');
    const owners = [...actionGraph].filter(([, src]) => isServerActionModule(src)).map(([file]) => file);
    expect(owners).toEqual([VERDICT_ACTION_MODULE]);
  });

  it('archive imports no module holding server actions', () => {
    const owners = [...moduleGraph(['app/review/[token]/archive/page.tsx'])]
      .filter(([, src]) => isServerActionModule(src))
      .map(([file]) => file);
    expect(owners).toEqual([]);
  });

  it('error boundary imports only pure modules', () => {
    expect([...moduleGraph(['app/review/error.tsx']).keys()].sort()).toEqual([
      'app/review/_link-status.tsx',
      'app/review/error.tsx',
      'components/brand-mark.tsx',
      'lib/social/review-messages.ts',
    ]);
  });

  it('imports no internal chrome, archive included', () => {
    const chrome = [
      'components/shell.tsx',
      'components/top-bar.tsx',
      'components/command-palette.tsx',
      'components/quick-task-form.tsx',
      'components/health-footer.tsx',
    ];
    const all = [...graph.keys(), ...moduleGraph(['app/review/[token]/archive/page.tsx']).keys()];
    expect(all.filter((f) => chrome.includes(f))).toEqual([]);
  });
});

describe('exportedActions', () => {
  it('reads the first statement past a braced return type', () => {
    const src = `'use server';\nexport async function f(a: { x: number }): Promise<{ ok: true }> {\n  await requireUser();\n  return { ok: true };\n}\n`;
    expect(exportedActions(src)).toEqual([{ name: 'f', line: 2, firstStatement: 'await requireUser();' }]);
  });
});
