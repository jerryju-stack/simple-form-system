import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { createApp } from '../server.ts';

async function tempDirectory(t: TestContext) {
  const directory = await mkdtemp(join(tmpdir(), 'simple-form-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

async function serve(directory: string) {
  const server = createApp(directory);
  const ready = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await ready;
  const base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
  return {
    base,
    list: async () => (await (await fetch(base + '/api/entries')).json()).entries,
    post: (body: unknown) => fetch(base + '/api/entries', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    }),
    close: () => new Promise<void>((done, fail) => server.close(error => error ? fail(error) : done())),
  };
}

test('首页及前端资源从正常入口可读取，新库为空', async t => {
  const app = await serve(await tempDirectory(t));
  try {
    const index = await fetch(app.base);
    assert.equal(index.status, 200);
    assert.match(await index.text(), /简易填写系统/);
    for (const path of ['/app.js', '/styles.css', '/theme-bootstrap.js']) {
      assert.equal((await fetch(app.base + path)).status, 200, path);
    }
    assert.deepEqual(await app.list(), []);
  } finally { await app.close(); }
});

test('并发重试只创建一条记录，编号冲突不覆盖内容，重启后可读取', async t => {
  const directory = await tempDirectory(t);
  const app = await serve(directory);
  const payload = { id: randomUUID(), title: ' 交接 ', content: '已完成填写。' };
  try {
    const writes = await Promise.all([app.post(payload), app.post(payload)]);
    assert.deepEqual(writes.map(response => response.status).sort(), [200, 201]);
    assert.deepEqual(await writes[0].json(), await writes[1].json());
    assert.equal((await app.post({ ...payload, content: '另一条内容' })).status, 409);
  } finally { await app.close(); }
  const reopened = await serve(directory);
  try {
    const entries = await reopened.list();
    assert.equal(entries.length, 1);
    assert.equal(entries[0].id, payload.id);
    assert.equal(entries[0].title, '交接');
    assert.equal(entries[0].content, payload.content);
  } finally { await reopened.close(); }
});

test('空白、超长和错误类型的字段不会写入', async t => {
  const app = await serve(await tempDirectory(t));
  const valid = { id: randomUUID(), title: '标题', content: '内容' };
  try {
    for (const change of [{ title: ' ' }, { title: '字'.repeat(81) }, { content: ' ' }, { content: '字'.repeat(2001) }, { content: 123 }, { id: '' }]) {
      assert.equal((await app.post({ ...valid, ...change })).status, 400);
    }
    assert.equal((await app.post({ ...valid, content: '字'.repeat(12000) })).status, 413);
    assert.deepEqual(await app.list(), []);
  } finally { await app.close(); }
});

test('最近记录限制为十条并按保存时间倒序显示', async t => {
  const app = await serve(await tempDirectory(t));
  try {
    for (let i = 0; i < 12; i++) {
      assert.equal((await app.post({ id: randomUUID(), title: String(i), content: '填写测试' })).status, 201);
    }
    const entries: { id: string; createdAt: string }[] = await app.list();
    assert.equal(entries.length, 10);
    const keys = entries.map(entry => entry.createdAt + '/' + entry.id);
    assert.deepEqual(keys, [...keys].sort().reverse());
  } finally { await app.close(); }
});
