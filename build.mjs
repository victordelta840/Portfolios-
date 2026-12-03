// Inlines the compiled TypeScript (dist/*.js) into the portfolio HTML.
// Usage: npm run build            (compiles with tsc, then runs this script)
//        node build.mjs [file.html]
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const htmlPath = join(root, process.argv[2] ?? 'Sahil_Sayankar_Portfolio.html');
const START = '/* ts-bundle:start */';
const END = '/* ts-bundle:end */';

const bundle = readdirSync(join(root, 'dist'))
  .filter((f) => f.endsWith('.js'))
  .sort()
  .map((f) => readFileSync(join(root, 'dist', f), 'utf8').trim())
  .join('\n')
  .replace(/<\/script/gi, '<\\/script');

const html = readFileSync(htmlPath, 'utf8');
const a = html.indexOf(START);
const b = html.indexOf(END);
if (a < 0 || b < a) {
  console.error(`Markers ${START} ... ${END} not found in ${htmlPath}`);
  process.exit(1);
}

writeFileSync(htmlPath, `${html.slice(0, a + START.length)}\n${bundle}\n${html.slice(b)}`);
console.log(`Inlined ${(bundle.length / 1024).toFixed(1)} KB of compiled TypeScript into ${htmlPath}`);
