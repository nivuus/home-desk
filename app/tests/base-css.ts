/** The base stylesheet as the bundle sees it. `src/styles/base/` holds it one file per concern;
 *  `src/index.ts` imports them in cascade order and rollup's CSS plugin joins the imported sheets
 *  with a newline. This reads the same files in the same order and joins them the same way, so a
 *  test that reads a rule (or the ORDER of two rules) reads exactly what the tablets receive.
 *
 *  The order is read from `index.ts`, never repeated here: a new file in `styles/base/` that
 *  `index.ts` does not import is not part of the stylesheet, and is not part of this text.
 *
 *  The files are found from `process.cwd()` (the app root, where `npm test` always runs), never
 *  from `new URL('…', import.meta.url)`: in a `@vitest-environment jsdom` file, Vite rewrites that
 *  pattern into an asset URL served by its dev server (`http://localhost:3000/…`), which
 *  `readFileSync` refuses ("The URL must be of scheme file"). `tests/jetons.test.ts` can use it
 *  because it runs in the default `node` environment, where Vite leaves the pattern alone. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const SRC = join(process.cwd(), 'src');

export function readBaseCss(): string {
  const index = readFileSync(join(SRC, 'index.ts'), 'utf8');
  const files = [...index.matchAll(/^import '\.\/(styles\/base\/[^']+\.css)';$/gm)].map((m) => m[1]);
  if (files.length === 0) throw new Error('index.ts imports no styles/base/*.css');
  return files.map((f) => readFileSync(join(SRC, f), 'utf8')).join('\n');
}
