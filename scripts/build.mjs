#!/usr/bin/env node
/**
 * Compila src/ en un único index.html 100% autocontenido y sin dependencias externas,
 * tal como exige el contrato de plugins iframe (srcdoc) de Super Productivity.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

function stripModuleSyntax(code) {
  return code
    .replace(/^\s*import[\s\S]*?from\s+['"][^'"]+['"];?\s*$/gm, '')
    .replace(/\bexport\s+(?=(?:async\s+)?(?:function|const|let|var|class)\b)/g, '');
}

const template = fs.readFileSync(path.join(rootDir, 'src/template.html'), 'utf8');
const css = fs.readFileSync(path.join(rootDir, 'src/styles.css'), 'utf8');

const jsFiles = [
  'src/core/utils.js',
  'src/core/parsers.js',
  'src/core/templates.js',
  'src/core/validator.js',
  'src/core/importer.js',
  'src/ui/app.js',
];

const bundledJs = [
  '(function () {',
  '  "use strict";',
  ...jsFiles.map((rel) => {
    const raw = fs.readFileSync(path.join(rootDir, rel), 'utf8');
    return `\n  /* --- ${rel} --- */\n${stripModuleSyntax(raw)}`;
  }),
  '})();',
].join('\n');

const outputHtml = template
  .replace('/*__INLINE_CSS__*/', () => css)
  .replace('/*__INLINE_JS__*/', () => bundledJs);

const outPath = path.join(rootDir, 'index.html');
fs.writeFileSync(outPath, outputHtml, 'utf8');

const sizeKb = (Buffer.byteLength(outputHtml, 'utf8') / 1024).toFixed(1);
console.log(`Built ${outPath} (${sizeKb} KB, 100% self-contained)`);
