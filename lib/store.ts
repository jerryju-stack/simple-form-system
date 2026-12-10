import { randomBytes, randomUUID, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { cleanAnswers, missing, sections, slots, type Answers, type Status } from './forms.ts';

export class Problem extends Error {
  status: number;
  constructor(status: number, msg: string) {
    super(msg);
    this.status = status;
  }
}
export function demand(test: unknown, message: string, status = 400): asserts test {
  if (!test) throw new Problem(status, message);
}
export type User = { id: string; phone: string; role: 'admin' | 'org' };
export type Org = { id: string; name: string };
export type CaseRow = {
  id: string;
  orgId: string;
  answers: string;
  status: Status;
  version: number;
  updated: string;
  org: string;
  owner: string;
};
export type Photo = { id: string; slot: string; mime: string };
type Body = Record<string, unknown>;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function hashToken(token: string) {
  return createHash('sha256').update(token).digest('hex');
}
function encodePassword(password: unknown) {
  demand(
    typeof password === 'string' && password.length >= 10 && password.length <= 128,
    '密码需为 10 至 128 位。',
  );
  const salt = randomBytes(16).toString('hex');
  return salt + ':' + scryptSync(password, salt, 32).toString('hex');
}
function phoneNo(phone: unknown) {
  demand(typeof phone === 'string' && /^1\d{10}$/.test(phone), '请输入 11 位手机号。');
  return phone;
}
export function openStore(dir: string, initial?: { phone: string; password: string }) {
  mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(join(dir, 'forms.sqlite'));
  function tx<T>(fn: () => T): T {
    db.exec('BEGIN IMMEDIATE');
    try {
      const v = fn();
      db.exec('COMMIT');
      return v;
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }
  db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000');
  try {
    tx(() => {
      const v = Number(db.prepare('PRAGMA user_version').get()?.user_version);
      demand(v <= 2, '数据库需要更新版本的程序。', 500);
      if (v === 2) return;
      db.exec(`
      CREATE TABLE organizations (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE);
      CREATE TABLE accounts (id TEXT PRIMARY KEY, phone TEXT NOT NULL UNIQUE, role TEXT NOT NULL, password TEXT NOT NULL);
      CREATE TABLE memberships (account TEXT REFERENCES accounts,org TEXT REFERENCES organizations, PRIMARY KEY(account,org));
      CREATE TABLE sessions (token TEXT PRIMARY KEY,account TEXT NOT NULL REFERENCES accounts, expires INTEGER NOT NULL);
      CREATE TABLE dossiers (id TEXT PRIMARY KEY, orgId TEXT NOT NULL REFERENCES organizations,owner TEXT NOT NULL REFERENCES accounts,
        answers TEXT NOT NULL,status TEXT NOT NULL,version INTEGER NOT NULL,updated TEXT NOT NULL);
      CREATE INDEX dossiers_org ON dossiers(orgId,status,updated);
      CREATE TABLE photos (id TEXT PRIMARY KEY,dossier TEXT NOT NULL REFERENCES dossiers,slot TEXT NOT NULL,mime TEXT NOT NULL,bytes BLOB NOT NULL,active INTEGER NOT NULL DEFAULT 1);
      CREATE INDEX photos_case ON photos(dossier,active,slot);
      CREATE TABLE history (id INTEGER PRIMARY KEY,dossier TEXT NOT NULL REFERENCES dossiers,action TEXT NOT NULL,actor TEXT NOT NULL,
        stamp TEXT NOT NULL,section TEXT NOT NULL,note TEXT NOT NULL,snapshot TEXT);
      PRAGMA user_version=2;
    `);
      const phone = phoneNo(initial?.phone ?? process.env.ADMIN_PHONE ?? '19900000000');
      const supplied = initial?.password ?? process.env.ADMIN_PASSWORD;
      const password = supplied ?? randomBytes(15).toString('base64url');
      db.prepare('INSERT INTO accounts VALUES (?,?,?,?)').run(
        randomUUID(),
        phone,
        'admin',
        encodePassword(password),
      );
      if (!supplied)
        writeFileSync(
          join(dir, '首次登录.txt'),
          '总部管理员\n手机号：' + phone + '\n密码：' + password + '\n',
          { mode: 0o600, flag: 'wx' },
        );
    });
  } catch (e) {
    db.close();
    throw e;
  }

  function orgs(user: User): Org[] {
    return (
      user.role === 'admin'
        ? db.prepare('SELECT * FROM organizations ORDER BY name').all()
        : db
            .prepare(
              'SELECT o.* FROM organizations o JOIN memberships m ON m.org=o.id WHERE m.account=? ORDER BY o.name',
            )
            .all(user.id)
    ) as Org[];
  }
  function canOrg(u: User, id: string) {
    demand(
      orgs(u).some((o) => o.id === id),
      '找不到可访问的机构。',
      404,
    );
  }
  function admin(u: User) {
    demand(u.role === 'admin', '需要总部管理员权限。', 403);
  }
  function record(u: User, id: string) {
    const r = db
      .prepare('SELECT d.*,o.name AS org FROM dossiers d JOIN organizations o ON d.orgId=o.id WHERE d.id=?')
      .get(id) as CaseRow | undefined;
    demand(r, '档案不存在。', 404);
    canOrg(u, r.orgId);
    return r;
  }
  function photos(id: string) {
    return db
      .prepare('SELECT id,slot,mime FROM photos WHERE dossier=? AND active=1 ORDER BY rowid')
      .all(id) as Photo[];
  }
  function detail(u: User, id: string) {
    const r = record(u, id);
    return {
      ...r,
      answers: JSON.parse(r.answers) as Answers,
      photos: photos(id),
      history: db
        .prepare('SELECT action,actor,stamp,section,note FROM history WHERE dossier=? ORDER BY id DESC')
        .all(id),
    };
  }
  function log(r: CaseRow, u: User, action: string, section = '', note = '', snapshot: string | null = null) {
    db.prepare(
      'INSERT INTO history(dossier,action,actor,stamp,section,note,snapshot) VALUES(?,?,?,?,?,?,?)',
    ).run(r.id, action, u.phone, new Date().toISOString(), section, note, snapshot);
  }
  function scope(u: User, org: string) {
    if (org) {
      canOrg(u, org);
      return 'd.orgId=?';
    }
    if (u.role === 'admin') return '1=1';
    return 'd.orgId IN (SELECT org FROM memberships WHERE account=?)';
  }
  function rows(u: User, org: string, approved = false) {
    const clause = scope(u, org);
    return db
      .prepare(
        'SELECT d.*,o.name AS org FROM dossiers d JOIN organizations o ON o.id=d.orgId WHERE ' +
          clause +
          (approved ? " AND d.status='approved'" : '') +
          ' ORDER BY d.updated DESC,d.id',
      )
      .all(...(org ? [org] : u.role === 'admin' ? [] : [u.id])) as CaseRow[];
  }
  function edit(u: User, id: string, version: unknown) {
    const r = record(u, id);
    demand(r.version === version, '资料已更新，请重新打开档案后再操作。', 409);
    return r;
  }
  function fillable(u: User, r: CaseRow) {
    demand(u.role === 'org' && ['draft', 'returned'].includes(r.status), '当前档案仅可查看。', 403);
  }
  function bump(r: CaseRow, status: Status = r.status, answers = r.answers) {
    db.prepare('UPDATE dossiers SET status=?,answers=?,updated=?,version=version+1 WHERE id=?').run(
      status,
      answers,
      new Date().toISOString(),
      r.id,
    );
  }
  const dummy = encodePassword(randomBytes(20).toString('hex'));
  return {
    db,
    orgs,
    admin,
    rows,
    detail,
    record,
    login(phone: unknown, password: unknown) {
      demand(
        typeof phone === 'string' && typeof password === 'string' && password.length <= 128,
        '手机号或密码有误。',
        401,
      );
      const row = db.prepare('SELECT * FROM accounts WHERE phone=?').get(phone) as
        | (User & { password: string })
        | undefined;
      const [salt, hash] = (row?.password ?? dummy).split(':');
      const match = timingSafeEqual(scryptSync(password, salt, 32), Buffer.from(hash, 'hex'));
      demand(match && row, '手机号或密码有误。', 401);
      const token = randomBytes(32).toString('hex');
      db.prepare('DELETE FROM sessions WHERE expires<=?').run(Date.now());
      db.prepare('INSERT INTO sessions VALUES (?,?,?)').run(
        hashToken(token),
        row.id,
        Date.now() + 12 * 3600_000,
      );
      return token;
    },
    user(token: string) {
      return db
        .prepare(
          'SELECT a.id,a.phone,a.role FROM sessions s JOIN accounts a ON a.id=s.account WHERE token=? AND expires>?',
        )
        .get(hashToken(token), Date.now()) as User | undefined;
    },
    logout(token: string) {
      db.prepare('DELETE FROM sessions WHERE token=?').run(hashToken(token));
    },
    newOrg(u: User, name: unknown) {
      admin(u);
      demand(typeof name === 'string' && name.trim() && name.length <= 80, '请填写机构名称。');
      demand(
        !db.prepare('SELECT 1 FROM organizations WHERE name=?').get(name.trim()),
        '机构名称已存在。',
        409,
      );
      const id = randomUUID();
      db.prepare('INSERT INTO organizations VALUES(?,?)').run(id, name.trim());
      return id;
    },
    accounts(u: User) {
      admin(u);
      return (
        db.prepare("SELECT id,phone,role FROM accounts WHERE role='org' ORDER BY phone").all() as User[]
      ).map((a) => ({ ...a, orgs: orgs(a) }));
    },
    setAccount(u: User, b: Body) {
      admin(u);
      return tx(() => {
        const phone = phoneNo(b.phone);
        const id = typeof b.id === 'string' ? b.id : randomUUID();
        const old = db.prepare("SELECT id,phone FROM accounts WHERE id=? AND role='org'").get(id);
        demand(!b.id || old, '机构账号不存在。', 404);
        demand(
          !db.prepare('SELECT 1 FROM accounts WHERE phone=? AND id<>?').get(phone, id),
          '手机号已被使用。',
          409,
        );
        demand(Array.isArray(b.orgs) && b.orgs.length > 0, '请至少选择一家机构。');
        const assigned = [...new Set(b.orgs)];
        for (const org of assigned) {
          demand(typeof org === 'string', '机构无效。');
          canOrg(u, org);
        }
        if (!old)
          db.prepare('INSERT INTO accounts VALUES (?,?,?,?)').run(
            id,
            phone,
            'org',
            encodePassword(b.password),
          );
        else {
          const password = b.password || (old.phone !== phone ? randomBytes(15).toString('base64url') : null);
          if (password) {
            db.prepare('UPDATE accounts SET phone=?,password=? WHERE id=?').run(
              phone,
              encodePassword(password),
              id,
            );
            b.issued = password;
          }
          db.prepare('DELETE FROM sessions WHERE account=?').run(id);
        }
        db.prepare('DELETE FROM memberships WHERE account=?').run(id);
        for (const org of assigned) db.prepare('INSERT INTO memberships VALUES(?,?)').run(id, org as string);
        return { id, issued: old && old.phone !== phone && !b.password ? b.issued : undefined };
      });
    },
    create(u: User, b: Body) {
      demand(u.role === 'org', '请使用机构账号建档。', 403);
      demand(typeof b.org === 'string' && typeof b.id === 'string' && uuid.test(b.id), '建档参数无效。');
      canOrg(u, b.org);
      demand(typeof b.name === 'string' && b.name.trim() && b.name.length <= 80, '请先输入员工姓名。');
      const existing = db.prepare('SELECT orgId,owner FROM dossiers WHERE id=?').get(b.id);
      if (existing) {
        demand(existing.orgId === b.org && existing.owner === u.id, '编号已使用。', 409);
        return detail(u, b.id);
      }
      db.prepare("INSERT INTO dossiers VALUES(?,?,?,?,'draft',1,?)").run(
        b.id,
        b.org,
        u.id,
        JSON.stringify({ 姓名: b.name.trim() }),
        new Date().toISOString(),
      );
      return detail(u, b.id);
    },
    save(u: User, id: string, b: Body) {
      return tx(() => {
        const r = edit(u, id, b.version);
        fillable(u, r);
        let answers: Answers;
        try {
          answers = cleanAnswers(b.answers);
        } catch (e) {
          throw new Problem(400, (e as Error).message);
        }
        demand(answers['姓名'], '请保留员工姓名。');
        bump(r, r.status, JSON.stringify(answers));
        return detail(u, id);
      });
    },
    transition(u: User, id: string, action: string, b: Body) {
      return tx(() => {
        const r = edit(u, id, b.version);
        if (action === 'submit') {
          fillable(u, r);
          const keys = photos(id).map((p) => p.slot);
          const gaps = sections
            .map((s) => ({ s, g: missing(s, JSON.parse(r.answers), keys) }))
            .filter((x) => x.g.length);
          demand(!gaps.length, gaps.map((x) => x.s.title + '：' + x.g.join('、')).join('；'));
          log(
            r,
            u,
            '提交',
            '',
            '',
            JSON.stringify({ version: r.version, answers: JSON.parse(r.answers), photos: photos(id) }),
          );
          bump(r, 'pending');
        } else {
          admin(u);
          demand(r.status === 'pending', '仅可审核待审档案。', 409);
          if (action === 'return') {
            demand(
              typeof b.note === 'string' && b.note.trim() && b.note.length <= 1000,
              '请填写具体修改原因。',
            );
            demand(
              typeof b.section === 'string' && sections.some((s) => s.id === b.section),
              '请选择需修改的材料。',
            );
            log(r, u, '退回', b.section, b.note.trim());
            bump(r, 'returned');
          } else {
            demand(action === 'approve', '未知操作。');
            log(r, u, '通过');
            bump(r, 'approved');
          }
        }
        return detail(u, id);
      });
    },
    addPhoto(u: User, id: string, slot: string, version: number, bytes: Buffer, mime: string) {
      return tx(() => {
        const r = edit(u, id, version);
        fillable(u, r);
        demand(
          slots.some((s) => s.key === slot),
          '材料位置无效。',
        );
        demand(
          photos(id).filter((p) => p.slot === slot).length < 5,
          '每项最多五张，请先移除需要更换的照片。',
        );
        db.prepare('INSERT INTO photos(id,dossier,slot,mime,bytes) VALUES(?,?,?,?,?)').run(
          randomUUID(),
          id,
          slot,
          mime,
          bytes,
        );
        bump(r);
        return detail(u, id);
      });
    },
    removePhoto(u: User, id: string, photo: string, version: number) {
      return tx(() => {
        const r = edit(u, id, version);
        fillable(u, r);
        demand(
          db.prepare('UPDATE photos SET active=0 WHERE id=? AND dossier=? AND active=1').run(photo, id)
            .changes,
          '照片不存在。',
          404,
        );
        bump(r);
        return detail(u, id);
      });
    },
    image(u: User, image: string) {
      const row = db.prepare('SELECT dossier FROM photos WHERE id=? AND active=1').get(image);
      demand(row, '照片不存在。', 404);
      record(u, String(row.dossier));
      return db.prepare('SELECT mime,bytes FROM photos WHERE id=?').get(image) as {
        mime: string;
        bytes: Uint8Array;
      };
    },
  };
}
