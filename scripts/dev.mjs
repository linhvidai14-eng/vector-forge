import * as esbuild from 'esbuild';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

const root = process.cwd();
const outDir = path.join(root, 'dist');
fs.mkdirSync(outDir, { recursive: true });
fs.copyFileSync(path.join(root, 'index.html'), path.join(outDir, 'index.html'));

const isPreview = process.argv.includes('--preview');
const port = Number(process.env.PORT || 5173);

if (!isPreview) {
  const [appCtx, workerCtx] = await Promise.all([
    esbuild.context({
      entryPoints: [path.join(root, 'src', 'main.tsx')],
      bundle: true,
      sourcemap: true,
      format: 'esm',
      target: 'es2022',
      outfile: path.join(outDir, 'app.js'),
      loader: { '.css': 'css' },
    }),
    esbuild.context({
      entryPoints: [path.join(root, 'src', 'engine', 'worker.ts')],
      bundle: true,
      sourcemap: true,
      format: 'esm',
      target: 'es2022',
      outfile: path.join(outDir, 'worker.js'),
    }),
  ]);
  await Promise.all([appCtx.watch(), workerCtx.watch()]);
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
};

const server = http.createServer((req, res) => {
  const cleanPath = decodeURIComponent((req.url || '/').split('?')[0]);
  const rel = cleanPath === '/' ? 'index.html' : cleanPath.replace(/^\/+/, '');
  const full = path.join(outDir, rel);
  if (!full.startsWith(outDir) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
    res.writeHead(404);
    res.end('Not found');
    return;
  }
  const ext = path.extname(full).toLowerCase();
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
  fs.createReadStream(full).pipe(res);
});

server.listen(port, '127.0.0.1', () => {
  console.log(`VectorForge running at http://localhost:${port}`);
});
