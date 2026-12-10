import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export type EntryInput = { id: string; title: string; content: string };
export type Entry = EntryInput & { createdAt: string };

export class RequestError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function parseEntry(value: unknown): EntryInput {
  if (!value || typeof value !== 'object') throw new RequestError(400, '请提交一条填写记录。');
  const { id, title, content } = value as Partial<EntryInput>;
  if (typeof id !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(id)) {
    throw new RequestError(400, '提交编号无效，请刷新页面。');
  }
  if (typeof title !== 'string' || !title.trim() || title.trim().length > 80) {
    throw new RequestError(400, '请填写 1 至 80 个字符的标题。');
  }
  if (typeof content !== 'string' || !content.trim() || content.trim().length > 2000) {
    throw new RequestError(400, '请填写 1 至 2000 个字符的内容。');
  }
  return { id, title: title.trim(), content: content.trim() };
}

export function openEntries(directory: string) {
  mkdirSync(directory, { recursive: true });
  const db = new DatabaseSync(join(directory, 'forms.sqlite'));
  try {
    db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; BEGIN IMMEDIATE');
    const version = db.prepare('PRAGMA user_version').get()?.user_version;
    if (version === 0) {
      db.exec(`
        CREATE TABLE entries (
          id TEXT NOT NULL PRIMARY KEY,
          title TEXT NOT NULL,
          content TEXT NOT NULL,
          createdAt TEXT NOT NULL
        ) STRICT;
        CREATE INDEX entries_recent ON entries(createdAt DESC, id DESC);
        PRAGMA user_version=1;
      `);
    } else if (version !== 1) {
      throw new Error('数据库版本高于当前程序支持的版本。');
    }
    db.exec('COMMIT');
  } catch (error) {
    db.close();
    throw error;
  }

  const insert = db.prepare('INSERT INTO entries VALUES (?, ?, ?, ?) ON CONFLICT(id) DO NOTHING');
  const byId = db.prepare('SELECT id, title, content, createdAt FROM entries WHERE id = ?');
  const recent = db.prepare('SELECT id, title, content, createdAt FROM entries ORDER BY createdAt DESC, id DESC LIMIT 10');

  return {
    save(input: EntryInput) {
      const result = insert.run(input.id, input.title, input.content, new Date().toISOString());
      const entry = byId.get(input.id) as Entry;
      if (entry.title !== input.title || entry.content !== input.content) {
        throw new RequestError(409, '该提交编号已保存其他内容，请核对最近记录。');
      }
      return { entry, created: result.changes === 1 };
    },
    recent: () => recent.all() as Entry[],
    close: () => db.close(),
  };
}
