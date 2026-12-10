import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { DatabaseSync } from 'node:sqlite';
import { test, type TestContext } from 'node:test';
import { unzipSync, strFromU8 } from 'fflate';
import { createApp } from '../server.ts';
import { sections, slots, visible, cleanAnswers, type Answers } from '../lib/forms.ts';

const adminPhone = '19900000000',
  phoneA = '19900000001',
  phoneB = '19900000002';
const password = 'fixture-only-password';
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aBYkAAAAASUVORK5CYII=',
  'base64',
);
async function temp(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), 'hr-v1-'));
  t.after(() => rm(dir, { force: true, recursive: true }));
  return dir;
}
async function start(dir: string) {
  const server = createApp(dir, { phone: adminPhone, password });
  const ready = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await ready;
  const base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
  function request(path: string, cookie = '', method = 'GET', body?: unknown) {
    return fetch(base + '/api/' + path, {
      method,
      headers: { cookie, 'Content-Type': 'application/json' },
      body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
    });
  }
  async function login(phone: string, pass = password) {
    const r = await request('login', '', 'POST', { phone, password: pass });
    assert.equal(r.status, 200);
    return r.headers.get('set-cookie')!.split(';')[0];
  }
  return {
    base,
    request,
    login,
    close: () =>
      new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve()))),
  };
}
type App = Awaited<ReturnType<typeof start>>;
async function init(app: App) {
  const hq = await app.login(adminPhone);
  const orgs: string[] = [];
  for (const name of ['甲院', '乙院', '丙院'])
    orgs.push((await (await app.request('orgs', hq, 'POST', { name })).json()).id);
  const alice = await (
    await app.request('accounts', hq, 'POST', { phone: phoneA, password, orgs: orgs.slice(0, 2) })
  ).json();
  await app.request('accounts', hq, 'POST', { phone: phoneB, password, orgs: orgs.slice(2) });
  return { hq, a: await app.login(phoneA), b: await app.login(phoneB), orgs, alice: alice.id };
}
function sample(): Answers {
  const a: Answers = {
    姓名: '测试员工甲',
    岗位类别: '非照护师',
    面试形式: '面谈',
    缴纳公积金: '否',
    缴纳社保: '否',
  };
  for (const s of sections)
    for (const f of s.fields)
      if (f.required && visible(f, a) && !a[f.key]) {
        a[f.key] =
          f.choices?.[0] ?? (f.type === 'date' ? '2026-01-01' : f.type === 'number' ? '3200.00' : '填写资料');
      }
  return {
    ...a,
    银行卡号: '00001234567890123456',
    身份证号码: '00000019900101000X',
    开户名: '测试员工甲',
    出生日期: '1990-01-01',
  };
}
test('旧版示例库升级后保留原数据，匿名接口关闭，原表可由登录账号下载', async (t) => {
  const dir = await temp(t);
  const old = new DatabaseSync(join(dir, 'forms.sqlite'));
  old.exec(
    "CREATE TABLE entries(id TEXT PRIMARY KEY,title TEXT);INSERT INTO entries VALUES('1','原始示例');PRAGMA user_version=1",
  );
  old.close();
  const app = await start(dir);
  try {
    assert.equal((await fetch(app.base)).status, 200);
    assert.equal((await app.request('entries')).status, 401);
    const cookie = await app.login(adminPhone);
    assert.equal((await app.request('entries', cookie)).status, 404);
    for (const s of sections.filter((s) => s.template)) {
      const r = await app.request('templates/' + s.id, cookie);
      assert.equal(r.status, 200);
      assert.ok((await r.arrayBuffer()).byteLength > 1000);
    }
  } finally {
    await app.close();
  }
  const db = new DatabaseSync(join(dir, 'forms.sqlite'));
  assert.equal(db.prepare('SELECT title FROM entries').get()?.title, '原始示例');
  db.close();
});
test('完整填报、照片、退回补正、通过、分机构导出及重启回读', async (t) => {
  const dir = await temp(t);
  const app = await start(dir);
  const id = randomUUID();
  let orgId = '';
  try {
    const { hq, a, b, orgs } = await init(app);
    orgId = orgs[0];
    assert.equal((await (await app.request('me', a)).json()).orgs.length, 2);
    const path = 'cases/' + id;
    let c = await (await app.request('cases', a, 'POST', { id, org: orgId, name: '测试员工甲' })).json();
    assert.equal((await app.request('cases', a, 'POST', { id, org: orgId, name: '测试员工甲' })).status, 201);
    assert.equal((await app.request(path, b)).status, 404);
    assert.equal((await app.request('cases?org=' + orgId, b)).status, 404);
    assert.equal((await app.request(path + '/submit', a, 'POST', { version: c.version })).status, 400);
    c = await (await app.request(path, a, 'PUT', { version: c.version, answers: sample() })).json();
    assert.equal((await app.request(path, a, 'PUT', { version: 1, answers: sample() })).status, 409);
    for (const slot of slots.filter((s) => s.required)) {
      const r = await fetch(
        app.base + '/api/' + path + '/photos?slot=' + slot.key + '&version=' + c.version,
        { method: 'POST', headers: { cookie: a }, body: png },
      );
      assert.equal(r.status, 201);
      c = await r.json();
    }
    assert.equal((await app.request('photos/' + c.photos[0].id, b)).status, 404);
    assert.equal((await app.request('photos/' + c.photos[0].id, hq)).status, 200);
    c = await (await app.request(path + '/submit', a, 'POST', { version: c.version })).json();
    assert.equal(c.status, 'pending');
    assert.equal((await app.request(path + '/approve', a, 'POST', { version: c.version })).status, 403);
    assert.equal((await app.request(path, a, 'PUT', { version: c.version, answers: sample() })).status, 403);
    assert.equal(
      (await app.request(path + '/return', hq, 'POST', { version: c.version, section: 'salary', note: '' }))
        .status,
      400,
    );
    c = await (
      await app.request(path + '/return', hq, 'POST', {
        version: c.version,
        section: 'salary',
        note: '请核对开户名',
      })
    ).json();
    assert.equal(c.status, 'returned');
    assert.equal(c.photos.length, 8);
    assert.equal(c.history[0].note, '请核对开户名');
    c = await (
      await app.request(path, a, 'PUT', { version: c.version, answers: { ...c.answers, 开户名: '已核对' } })
    ).json();
    const oldPhoto = c.photos[0];
    c = await (
      await app.request(path + '/photos', a, 'DELETE', { version: c.version, photo: oldPhoto.id })
    ).json();
    assert.equal((await app.request(path + '/submit', a, 'POST', { version: c.version })).status, 400);
    c = await (
      await fetch(app.base + '/api/' + path + '/photos?slot=' + oldPhoto.slot + '&version=' + c.version, {
        method: 'POST',
        headers: { cookie: a },
        body: png,
      })
    ).json();
    c = await (await app.request(path + '/submit', a, 'POST', { version: c.version })).json();
    async function exported(cookie: string, org: string) {
      const r = await app.request('export?org=' + org, cookie);
      assert.equal(r.status, 200);
      return unzipSync(new Uint8Array(await r.arrayBuffer()));
    }
    assert.doesNotMatch(strFromU8((await exported(hq, ''))['xl/worksheets/sheet1.xml']), /测试员工甲/);
    c = await (await app.request(path + '/approve', hq, 'POST', { version: c.version })).json();
    assert.equal(c.status, 'approved');
    for (const [cookie, org] of [
      [a, orgId],
      [hq, ''],
    ]) {
      const files = await exported(cookie, org);
      assert.equal(Object.keys(files).filter((k) => k.startsWith('xl/worksheets/')).length, 6);
      const sheet = strFromU8(files['xl/worksheets/sheet1.xml']);
      assert.match(sheet, /测试员工甲/);
      assert.match(sheet, /00001234567890123456/);
      assert.match(sheet, /已核对/);
    }
    assert.doesNotMatch(strFromU8((await exported(b, orgs[2]))['xl/worksheets/sheet1.xml']), /测试员工甲/);
    assert.equal((await app.request('export?org=' + orgId, b)).status, 404);
  } finally {
    await app.close();
  }
  const restarted = await start(dir);
  try {
    const c = await (await restarted.request('cases/' + id, await restarted.login(phoneA))).json();
    assert.equal(c.orgId, orgId);
    assert.equal(c.status, 'approved');
    assert.equal(c.photos.length, 8);
    assert.equal(c.history.length, 4);
  } finally {
    await restarted.close();
  }
});
test('总部换号、重分配机构并撤销旧会话，原档案保留', async (t) => {
  const app = await start(await temp(t));
  try {
    const { hq, a, b, orgs, alice } = await init(app);
    const id = randomUUID();
    await app.request('cases', a, 'POST', { id, org: orgs[1], name: '交接档案' });
    assert.equal((await app.request('accounts', b)).status, 403);
    const change = await (
      await app.request('accounts', hq, 'POST', { id: alice, phone: '19900000003', orgs: [orgs[1]] })
    ).json();
    assert.ok(change.issued);
    assert.equal((await app.request('me', a)).status, 401);
    assert.equal((await app.request('login', '', 'POST', { phone: phoneA, password })).status, 401);
    const next = await app.login('19900000003', change.issued);
    assert.equal((await (await app.request('cases?org=' + orgs[1], next)).json())[0].id, id);
    assert.equal((await app.request('cases?org=' + orgs[0], next)).status, 404);
  } finally {
    await app.close();
  }
});
test('岗位分支及原表条件', () => {
  const a = sample();
  a['照护师等级'] = '高级';
  assert.equal(cleanAnswers(a)['照护师等级'], undefined);
  a['岗位类别'] = '照护师';
  assert.equal(cleanAnswers(a)['试用期基本工资'], undefined);
  const interview = sections[1];
  assert.ok(interview.fields.filter((f) => f.choices?.includes('5')).length === 11);
  assert.throws(() => cleanAnswers({ ...a, 出生日期: '2000-19-01' }));
});
