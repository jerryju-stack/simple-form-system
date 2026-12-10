import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { stripTypeScriptTypes } from 'node:module';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { demand, openStore, Problem } from './lib/store.ts';
import { workbook } from './lib/workbook.ts';

const root = fileURLToPath(new URL('.', import.meta.url));
const assets: Record<string, [string, string]> = {
  '/': ['src/index.html', 'text/html'],
  '/app.js': ['src/app.ts', 'text/javascript'],
  '/lib/forms.ts': ['lib/forms.ts', 'text/javascript'],
  '/styles.css': ['src/styles.css', 'text/css'],
  '/theme-bootstrap.js': ['src/theme-bootstrap.js', 'text/javascript'],
};
const templates: Record<string, string> = {
  application: '应聘信息登记表.docx',
  interview: '面试评估表.doc',
  employee: '员工信息登记表.xlsx',
  salary: '入职薪资信息.docx',
  handbook: '员工手册阅读签名.pdf',
};
function json(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}
async function bytes(req: IncomingMessage, limit: number) {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > limit) {
      req.resume();
      throw new Problem(413, '内容过大，照片每张最多 8 MB。');
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
function pictureType(b: Buffer) {
  if (
    b.length >= 24 &&
    b.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) &&
    b.toString('ascii', 12, 16) === 'IHDR'
  )
    return 'image/png';
  if (b.length >= 4 && b[0] === 255 && b[1] === 216 && b[2] === 255) return 'image/jpeg';
  if (b.length >= 16 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP')
    return 'image/webp';
  throw new Problem(415, '请上传 JPG、PNG 或 WebP 图片。');
}
function download(res: ServerResponse, name: string, type: string, body: Buffer) {
  res.writeHead(200, {
    'Content-Type': type,
    'Content-Disposition': "attachment; filename*=UTF-8''" + encodeURIComponent(name),
  });
  res.end(body);
}
export function createApp(directory: string, initial?: { phone: string; password: string }) {
  const store = openStore(directory, initial);
  const attempts = new Map<string, { n: number; until: number }>();
  const server = createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; img-src 'self' data:",
    );
    try {
      const host = req.headers.host,
        port = req.socket.localPort;
      const suffix = port === 80 ? '' : ':' + port;
      demand(
        host && ['127.0.0.1' + suffix, 'localhost' + suffix].includes(host),
        '请使用本机地址访问。',
        403,
      );
      const origin = 'http://' + host;
      demand(!req.headers.origin || req.headers.origin === origin, '请从本网站提交。', 403);
      const url = new URL(req.url ?? '/', origin),
        path = url.pathname,
        m = req.method;
      if (path === '/favicon.ico') {
        res.writeHead(204);
        res.end();
        return;
      }
      if (Object.hasOwn(assets, path)) {
        demand(m === 'GET' || m === 'HEAD', '该资源仅支持读取。', 405);
        const [file, mime] = assets[path];
        const src = await readFile(join(root, file), 'utf8');
        res.writeHead(200, { 'Content-Type': mime + '; charset=utf-8' });
        res.end(m === 'HEAD' ? undefined : file.endsWith('.ts') ? stripTypeScriptTypes(src) : src);
        return;
      }
      demand(path.startsWith('/api/'), '页面不存在。', 404);
      const token =
        (req.headers.cookie ?? '')
          .split(';')
          .map((c) => c.trim())
          .find((c) => c.startsWith('hr_sid='))
          ?.slice(7) ?? '';
      if (path !== '/api/login') demand(store.user(token), '请先登录。', 401);
      let b: Record<string, unknown> = {};
      let image: Buffer | undefined;
      if (m === 'POST' && /^\/api\/cases\/[\w-]+\/photos$/.test(path))
        image = await bytes(req, 8 * 1024 * 1024);
      else if (m === 'POST' || m === 'PUT' || m === 'DELETE') {
        demand(req.headers['content-type']?.split(';')[0] === 'application/json', '请使用 JSON 提交。', 415);
        const raw = await bytes(req, 256 * 1024);
        try {
          b = JSON.parse(raw.toString('utf8'));
        } catch {
          throw new Problem(400, '请求格式无效。');
        }
        demand(b && typeof b === 'object' && !Array.isArray(b), '请求格式无效。');
      }
      if (path === '/api/login' && m === 'POST') {
        const key = String(b.phone).slice(0, 16);
        const now = Date.now();
        for (const [k, v] of attempts) if (v.until <= now) attempts.delete(k);
        const rate = attempts.get(key) ?? { n: 0, until: now + 15 * 60_000 };
        demand(rate.n < 12, '尝试过多，请稍后再试。', 429);
        try {
          const sid = store.login(b.phone, b.password);
          attempts.delete(key);
          res.setHeader('Set-Cookie', 'hr_sid=' + sid + '; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200');
          return json(res, 200, { ok: true });
        } catch (e) {
          rate.n++;
          attempts.set(key, rate);
          throw e;
        }
      }
      const u = store.user(token);
      demand(u, '请先登录。', 401);
      if (path === '/api/me' && m === 'GET') return json(res, 200, { user: u, orgs: store.orgs(u) });
      if (path === '/api/logout' && m === 'POST') {
        store.logout(token);
        res.setHeader('Set-Cookie', 'hr_sid=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0');
        return json(res, 200, {});
      }
      if (path === '/api/orgs' && m === 'POST') return json(res, 201, { id: store.newOrg(u, b.name) });
      if (path === '/api/accounts' && m === 'GET') return json(res, 200, store.accounts(u));
      if (path === '/api/accounts' && m === 'POST') return json(res, 200, store.setAccount(u, b));
      const org = url.searchParams.get('org') ?? '';
      if (path === '/api/export' && m === 'GET')
        return download(
          res,
          '人事档案台账-' + new Date().toISOString().slice(0, 10) + '.xlsx',
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          workbook(store.rows(u, org, true)),
        );
      if (path === '/api/cases' && m === 'GET')
        return json(
          res,
          200,
          store.rows(u, org).map((r) => {
            const a = JSON.parse(r.answers);
            return {
              id: r.id,
              org: r.org,
              orgId: r.orgId,
              status: r.status,
              updated: r.updated,
              name: a['姓名'],
              job: a['岗位'] || a['申请职位'] || '',
            };
          }),
        );
      if (path === '/api/cases' && m === 'POST') return json(res, 201, store.create(u, b));
      const parts = path.split('/');
      const id = parts[3] ?? '',
        action = parts[4];
      if (parts[2] === 'cases' && id && parts.length <= 5) {
        if (!action && m === 'GET') return json(res, 200, store.detail(u, id));
        if (!action && m === 'PUT') return json(res, 200, store.save(u, id, b));
        if (action === 'photos' && m === 'POST' && image)
          return json(
            res,
            201,
            store.addPhoto(
              u,
              id,
              url.searchParams.get('slot') ?? '',
              Number(url.searchParams.get('version')),
              image,
              pictureType(image),
            ),
          );
        if (action === 'photos' && m === 'DELETE')
          return json(res, 200, store.removePhoto(u, id, String(b.photo), Number(b.version)));
        if (action && ['submit', 'return', 'approve'].includes(action) && m === 'POST')
          return json(res, 200, store.transition(u, id, action, b));
      }
      if (parts[2] === 'photos' && id && parts.length === 4 && m === 'GET') {
        const p = store.image(u, id);
        res.writeHead(200, { 'Content-Type': p.mime });
        res.end(p.bytes);
        return;
      }
      if (parts[2] === 'templates' && Object.hasOwn(templates, id) && m === 'GET')
        return download(
          res,
          templates[id],
          'application/octet-stream',
          await readFile(join(root, 'assets', 'templates', templates[id])),
        );
      throw new Problem(404, '页面或接口不存在。');
    } catch (e) {
      if (e instanceof Problem) return json(res, e.status, { error: e.message });
      const id = randomUUID();
      console.error('处理失败', id, e instanceof Error ? e.name : 'Error');
      json(res, 500, { error: '操作未完成，请刷新核对后重试。', requestId: id });
    }
  });
  server.once('close', () => store.db.close());
  return server;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT ?? 3210);
  demand(Number.isInteger(port) && port > 0 && port < 65536, 'PORT 无效。');
  const app = createApp(resolve(root, process.env.DATA_DIR ?? 'data'));
  app.listen(port, '127.0.0.1', () => console.log('简易填写系统 http://127.0.0.1:' + port));
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => app.close());
}
