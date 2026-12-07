#!/usr/bin/env node
/**
 * Empaqueta Bulk Add Tasks Pro en:
 * 1) dist/<id>-v<version>.zip          -> ZIP instalable directamente desde Super Productivity
 * 2) dist/<id>-v<version>-source.zip   -> ZIP completo con código fuente, tests, scripts y documentación
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const manifest = JSON.parse(fs.readFileSync(path.join(rootDir, 'manifest.json'), 'utf8'));
const version = manifest.version;
const distDir = path.join(rootDir, 'dist');
const stageDir = path.join(distDir, `${manifest.id}-v${version}`);
const pluginZipPath = path.join(distDir, `${manifest.id}-v${version}.zip`);
const sourceZipPath = path.join(distDir, `${manifest.id}-v${version}-source.zip`);

fs.mkdirSync(distDir, { recursive: true });
fs.rmSync(stageDir, { recursive: true, force: true });
fs.rmSync(pluginZipPath, { force: true });
fs.rmSync(sourceZipPath, { force: true });
fs.mkdirSync(stageDir, { recursive: true });

const requiredFiles = ['manifest.json', 'index.html', 'icon.svg', 'LICENSE'];
for (const file of requiredFiles) {
  const src = path.join(rootDir, file);
  if (!fs.existsSync(src)) {
    throw new Error(`Archivo requerido no encontrado: ${file}. Ejecuta primero "npm run build".`);
  }
  fs.copyFileSync(src, path.join(stageDir, file));
}

// 1. ZIP instalable (archivos en raíz del ZIP)
const pyPluginZip = `
import os, sys, zipfile
stage_dir, zip_path = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(zip_path, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
    for name in sorted(os.listdir(stage_dir)):
        full = os.path.join(stage_dir, name)
        if os.path.isfile(full):
            zf.write(full, arcname=name)
`;
execFileSync('python3', ['-c', pyPluginZip, stageDir, pluginZipPath], { stdio: 'inherit' });

// 2. ZIP de código fuente completo (excluyendo dist/ y node_modules/)
const pySourceZip = `
import os, sys, zipfile
root_dir, zip_path, prefix = sys.argv[1], sys.argv[2], sys.argv[3]
skip_dirs = {'dist', 'node_modules', '.git', '__pycache__'}
with zipfile.ZipFile(zip_path, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
    for dirpath, dirnames, filenames in os.walk(root_dir):
        dirnames[:] = sorted([d for d in dirnames if d not in skip_dirs])
        for fname in sorted(filenames):
            full = os.path.join(dirpath, fname)
            rel = os.path.relpath(full, root_dir)
            zf.write(full, arcname=os.path.join(prefix, rel))
`;
execFileSync('python3', ['-c', pySourceZip, rootDir, sourceZipPath, `${manifest.id}-v${version}`], {
  stdio: 'inherit',
});

for (const [label, filePath] of [
  ['Installable ZIP', pluginZipPath],
  ['Source ZIP     ', sourceZipPath],
]) {
  const buf = fs.readFileSync(filePath);
  const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
  const sizeKb = (buf.length / 1024).toFixed(1);
  console.log(`${label}: ${filePath} (${sizeKb} KB) | SHA-256: ${sha256}`);
}
