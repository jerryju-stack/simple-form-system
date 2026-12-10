import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { stripTypeScriptTypes } from 'node:module';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openEntries, parseEntry, RequestError } from './lib/entries.ts';

const root = fileURLToPath(new URL('.', import.meta.url));
const assets = new Map([
  ['/', ['index.html', 'text/html']],
  ['/app.js', ['app.ts', 'text/javascript']],
  ['/theme-bootstrap.js', ['theme-bootstrap.js', 'text/javascript']],
  ['/styles.css', ['styles.css', 'text/css']],
]);

function json(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

async function readBody(req: IncomingMessage) {
  if (req.headers['content-type']?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
    throw new RequestError(415, '请使用 JSON 格式提交。');
  }
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    bytes += chunk.length;
    if (bytes > 32 * 1024) {
      req.resume();
      throw new RequestError(413, '提交的内容太长。');
    }
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
  } catch {
    throw new RequestError(400, '提交的数据格式有误。');
  }
}

export function createApp(directory: string) {
  const entries = openEntries(directory);
  const server = createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    try {
      const host = req.headers.host;
      const port = req.socket.localPort;
      const allowedHosts = port === 80 ? ['127.0.0.1', 'localhost'] : ['127.0.0.1:' + port, 'localhost:' + port];
      if (!host || !allowedHosts.includes(host)) throw new RequestError(403, '请使用本机地址访问。');
      const origin = 'http://' + host;
      if (req.headers.origin && req.headers.origin !== origin) throw new RequestError(403, '请在本站提交。');
      const path = new URL(req.url ?? '/', origin).pathname;
      if (path === '/favicon.ico' && req.method === 'GET') {
        res.writeHead(204);
        return res.end();
      }
      if (path === '/api/entries') {
        if (req.method === 'GET') return json(res, 200, { entries: entries.recent() });
        if (req.method === 'POST') {
          const { entry, created } = entries.save(parseEntry(await readBody(req)));
          return json(res, created ? 201 : 200, { entry });
        }
        res.setHeader('Allow', 'GET, POST');
        throw new RequestError(405, '该接口支持读取和提交。');
      }
      const asset = assets.get(path);
      if (!asset) throw new RequestError(404, '页面不存在。');
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.setHeader('Allow', 'GET, HEAD');
        throw new RequestError(405, '该页面仅支持读取。');
      }
      const [filename, mime] = asset;
      const raw = await readFile(join(root, 'src', filename), 'utf8');
      const body = filename.endsWith('.ts') ? stripTypeScriptTypes(raw) : raw;
      res.writeHead(200, { 'Content-Type': mime + '; charset=utf-8' });
      res.end(req.method === 'HEAD' ? undefined : body);
    } catch (error) {
      if (error instanceof RequestError) return json(res, error.status, { error: error.message });
      const id = randomUUID();
      console.error('请求处理失败', id, error instanceof Error ? error.name : 'UnknownError');
      json(res, 500, { error: '保存或读取失败，请稍后重试。', requestId: id });
    }
  });
  server.once('close', () => entries.close());
  return server;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT ?? 3210);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT 必须在 1 到 65535 之间。');
  const dataDir = resolve(root, process.env.DATA_DIR ?? 'data');
  const server = createApp(dataDir);
  server.listen(port, '127.0.0.1', () => console.log('简易填写系统 http://127.0.0.1:' + port));
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => server.close());
}
