import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary',
  '.dxf': 'text/plain; charset=utf-8',
};

let currentPort = 3000;
const HOST = '127.0.0.1';

const server = http.createServer((req, res) => {
  let reqPath = decodeURI(req.url.split('?')[0]);
  if (reqPath === '/') reqPath = '/index.html';
  if (reqPath.includes('node:assert') || reqPath.endsWith('/assert')) {
    reqPath = '/vendor/shims/node-assert.js';
  }
  const filePath = path.join(process.cwd(), reqPath.replace(/^\//, ''));
  if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
    const ext = path.extname(filePath).toLowerCase();
    res.setHeader('Content-Type', MIME[ext] || 'application/octet-stream');
    res.setHeader('Access-Control-Allow-Origin', '*');
    fs.createReadStream(filePath).pipe(res);
  } else {
    res.statusCode = 404;
    res.end('Not found: ' + reqPath);
  }
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    currentPort += 1;
    server.listen(currentPort, HOST);
  } else {
    console.error('Server error:', err);
  }
});

server.listen(currentPort, HOST, () => {
  console.log(`GLB-PCF Editor dev server running at http://${HOST}:${currentPort}/`);
});
