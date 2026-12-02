import * as esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const outDir = path.join(root, 'dist');
fs.mkdirSync(outDir, { recursive: true });

await Promise.all([
  esbuild.build({
    entryPoints: [path.join(root, 'src', 'main.tsx')],
    bundle: true,
    minify: true,
    sourcemap: true,
    format: 'esm',
    target: 'es2022',
    outfile: path.join(outDir, 'app.js'),
    loader: { '.css': 'css' },
  }),
  esbuild.build({
    entryPoints: [path.join(root, 'src', 'engine', 'worker.ts')],
    bundle: true,
    minify: true,
    sourcemap: true,
    format: 'esm',
    target: 'es2022',
    outfile: path.join(outDir, 'worker.js'),
  }),
]);

fs.copyFileSync(path.join(root, 'index.html'), path.join(outDir, 'index.html'));
console.log('✓ Built VectorForge cleanly to dist/ (app.js, app.css, worker.js, index.html)');
