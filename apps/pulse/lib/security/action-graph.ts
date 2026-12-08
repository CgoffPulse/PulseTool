/**
 * Static walk of a module graph, for tests that pin which server actions a
 * public page can reach. Next.js runs any server action owned by the
 * requested page's module graph directly on that page, without the proxy,
 * and every page's graph includes the root layout.
 *
 * Test helper only. It follows relative and `@/` imports and ignores packages.
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const APP_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

const EXTENSIONS = ['.ts', '.tsx', '/index.ts', '/index.tsx'];
const IMPORT_RE =
  /(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]|import\s*\(\s*['"]([^'"]+)['"]\s*\)|import\s+['"]([^'"]+)['"]/g;
const DIRECTIVE_PREFIX = String.raw`^\s*(?:(?:\/\/[^\n]*\n|\/\*[\s\S]*?\*\/)\s*)*`;
const USE_SERVER_RE = new RegExp(`${DIRECTIVE_PREFIX}['"]use server['"]`);

function resolveSpec(from: string, spec: string): string | null {
  let base: string;
  if (spec.startsWith('@/')) base = join(APP_ROOT, spec.slice(2));
  else if (spec.startsWith('.')) base = resolve(dirname(from), spec);
  else return null;
  if (existsSync(base) && statSync(base).isFile()) return base;
  for (const ext of EXTENSIONS) if (existsSync(base + ext)) return base + ext;
  return null;
}

/** Every local module reachable from `entries` (paths relative to APP_ROOT), keyed by relative path. */
export function moduleGraph(entries: string[]): Map<string, string> {
  const seen = new Map<string, string>();
  const stack = entries.map((e) => join(APP_ROOT, e));
  while (stack.length > 0) {
    const file = stack.pop() as string;
    const rel = relative(APP_ROOT, file);
    if (seen.has(rel)) continue;
    const src = readFileSync(file, 'utf8');
    seen.set(rel, src);
    for (const m of src.matchAll(IMPORT_RE)) {
      const target = resolveSpec(file, m[1] ?? m[2] ?? m[3]);
      if (target && !seen.has(relative(APP_ROOT, target))) stack.push(target);
    }
  }
  return seen;
}

export function isServerActionModule(src: string): boolean {
  return USE_SERVER_RE.test(src);
}

/** Exported async functions with the first statement of each body. */
export function exportedActions(src: string): Array<{ name: string; line: number; firstStatement: string }> {
  const out: Array<{ name: string; line: number; firstStatement: string }> = [];
  const re = /^export\s+async\s+function\s+(\w+)\s*\(/gm;
  for (const m of src.matchAll(re)) {
    const start = m.index ?? 0;
    // Skip the parameter list and return type up to the body's opening brace.
    let parens = 0;
    let angles = 0;
    let i = start + m[0].length - 1;
    for (; i < src.length; i++) {
      const c = src[i];
      if (c === '(') parens++;
      else if (c === ')') parens--;
      else if (c === '<') angles++;
      else if (c === '>' && src[i - 1] !== '=') angles--;
      else if (c === '{' && parens === 0 && angles === 0) break;
    }
    const body = src.slice(i + 1);
    const firstStatement = body.replace(/^\s*(?:\/\/[^\n]*\n\s*)*/, '').split('\n')[0].trim();
    out.push({ name: m[1], line: src.slice(0, start).split('\n').length, firstStatement });
  }
  return out;
}
