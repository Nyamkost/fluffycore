import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const htmlPath = path.join(rootDir, 'nyamka-pet-preview.html');
const newYearEntry = path.join(rootDir, 'src', 'newyear', 'newyear-mode.ts');
const newYearCssPath = path.join(rootDir, 'src', 'newyear', 'newyear-mode.css');

const PORT = Number(process.env.PORT) || 4178;
const HOST = process.env.HOST || '127.0.0.1';

async function buildNewYearBundle() {
  const res = await esbuild.build({
    entryPoints: [newYearEntry],
    bundle: true,
    format: 'esm',
    target: ['es2020'],
    write: false,
    sourcemap: false,
  });
  return res.outputFiles[0].text;
}

let cachedNewYearJs = '';
try {
  cachedNewYearJs = await buildNewYearBundle();
  console.log('Bundled src/newyear/newyear-mode.ts successfully');
} catch (err) {
  console.error('Failed to bundle src/newyear/newyear-mode.ts:', err);
  process.exit(1);
}

const server = http.createServer(async (req, res) => {
  let urlPath = '/';
  try {
    urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bad Request');
    return;
  }

  if (urlPath === '/' || urlPath === '/index.html' || urlPath === '/nyamka-pet-preview.html') {
    let htmlStat;
    try {
      htmlStat = fs.statSync(htmlPath);
    } catch {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }
    if (!htmlStat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }
    fs.readFile(htmlPath, (err, data) => {
      if (err) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Failed to read nyamka-pet-preview.html');
        return;
      }
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-cache',
      });
      res.end(data);
    });
    return;
  }

  if (urlPath === '/newyear-mode.js') {
    res.writeHead(200, {
      'Content-Type': 'application/javascript; charset=utf-8',
      'Cache-Control': 'no-cache',
    });
    res.end(cachedNewYearJs);
    return;
  }

  if (urlPath === '/newyear-mode.css') {
    let cssStat;
    try {
      cssStat = fs.statSync(newYearCssPath);
    } catch {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }
    if (!cssStat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }
    fs.readFile(newYearCssPath, (err, data) => {
      if (err) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Failed to read newyear-mode.css');
        return;
      }
      res.writeHead(200, {
        'Content-Type': 'text/css; charset=utf-8',
        'Cache-Control': 'no-cache',
      });
      res.end(data);
    });
    return;
  }

  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Not found');
});

server.listen(PORT, HOST, () => {
  console.log(`Nyamka pet local preview listening on http://${HOST}:${PORT}`);
});
