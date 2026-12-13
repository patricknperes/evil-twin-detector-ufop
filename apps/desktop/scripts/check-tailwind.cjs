// Verify actual Tailwind CSS generation without starting Electron or accessing a network.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { compile } = require('tailwindcss');
const cssPath = path.resolve(__dirname, '../renderer/src/ui/tailwind.css');
const source = fs.readFileSync(cssPath, 'utf8');
async function main() {
  assert.doesNotMatch(source, /@import[^;]*preflight/);
  assert.match(source, /source\(none\)/);
  const compiler = await compile(source, {
    base: path.dirname(cssPath),
    loadStylesheet: async (id, base) => {
      const file = require.resolve(id, { paths: [base, __dirname] });
      return { path: file, base: path.dirname(file), content: fs.readFileSync(file, 'utf8') };
    },
  });
  assert.equal(compiler.root, 'none');
  assert.ok(compiler.sources.some((entry) => entry.pattern === './primitives'));
  assert.ok(compiler.sources.some((entry) => entry.pattern === './design-system'));
  assert.ok(compiler.sources.some((entry) => entry.pattern === './layoutComponents'));
  assert.ok(compiler.sources.some((entry) => entry.pattern === './templates'));
  assert.ok(compiler.sources.some((entry) => entry.pattern === '../catalog'));
  const utilities = ['shrink-0', 'bg-etd-border', 'h-px', 'w-full', 'h-full', 'w-px', 'bg-etd-background', 'bg-etd-surface', 'text-etd-text', 'text-etd-danger', 'bg-etd-danger-bg', 'font-sans', 'font-mono', 'rounded-etd', 'flex', 'grid', 'inline-flex', 'items-center', 'items-start', 'justify-between', 'justify-end', 'justify-center', 'justify-items-center', 'flex-wrap', 'gap-1', 'gap-2', 'gap-3', 'gap-4', 'gap-6', 'mt-3', 'mt-4', 'my-3'];
  const css = compiler.build([...utilities, 'dark:bg-etd-surface']);
  for (const name of utilities) {
    assert.ok(css.includes(`.${name} {`), `Missing generated utility: ${name}`);
  }
  assert.match(css, /background-color:\s*var\(--etd-border\)/);
  assert.doesNotMatch(css, /box-sizing:\s*border-box/);
  assert.match(css, /data-etd-theme="dark"/);
  assert.match(css, /font-family:\s*var\(--etd-font-sans\)/);
  assert.match(css, /background-color:\s*var\(--etd-danger-bg\)/);
  console.log('ETD Tailwind tokens: OK (32 utilities + dark variant, explicit sources, no Preflight)');
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
