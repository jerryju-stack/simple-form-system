import type { Entry } from '../lib/entries.ts';

const form = document.querySelector<HTMLFormElement>('#entry-form')!;
const fields = document.querySelector<HTMLFieldSetElement>('#fields')!;
const title = document.querySelector<HTMLInputElement>('#title')!;
const content = document.querySelector<HTMLTextAreaElement>('#content')!;
const counter = document.querySelector('#counter')!;
const save = document.querySelector<HTMLButtonElement>('#save')!;
const refresh = document.querySelector<HTMLButtonElement>('#refresh')!;
const notice = document.querySelector('#notice')!;
const history = document.querySelector('#history')!;
const theme = document.querySelector<HTMLSelectElement>('[data-theme-control]')!;
theme.value = document.documentElement.dataset.themePreference ?? 'system';

const dateFormat = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' });
const draftKey = 'simple-form.draft.v1';
let id: string = crypto.randomUUID();
let readRevision = 0;
try {
  const draft = JSON.parse(sessionStorage.getItem(draftKey) ?? 'null');
  if (draft && typeof draft.id === 'string' && typeof draft.title === 'string' && typeof draft.content === 'string') {
    id = draft.id;
    title.value = draft.title;
    content.value = draft.content;
  }
} catch { /* Storage may be disabled. */ }
counter.textContent = content.value.length + ' / 2000';

form.addEventListener('input', () => {
  id = crypto.randomUUID();
  counter.textContent = content.value.length + ' / 2000';
  notice.textContent = '';
  try {
    sessionStorage.setItem(draftKey, JSON.stringify({ id, title: title.value, content: content.value }));
  } catch { /* Current inputs remain available in memory. */ }
});

function renderEntries(entries: Entry[]) {
  if (!entries.length) {
    const empty = document.createElement('div');
    empty.className = 'empty';
    const heading = document.createElement('strong');
    heading.textContent = '暂无记录';
    const hint = document.createElement('p');
    hint.textContent = '保存后可在这里查看填写内容。';
    empty.append(heading, hint);
    history.replaceChildren(empty);
    return;
  }
  const rows = entries.map(entry => {
    const row = document.createElement('details');
    const summary = document.createElement('summary');
    summary.append(entry.title);
    const time = document.createElement('time');
    time.dateTime = entry.createdAt;
    time.textContent = dateFormat.format(new Date(entry.createdAt));
    summary.append(time);
    const text = document.createElement('p');
    text.className = 'entry-text';
    text.textContent = entry.content;
    row.append(summary, text);
    return row;
  });
  history.replaceChildren(...rows);
}

async function loadEntries() {
  const revision = ++readRevision;
  refresh.disabled = true;
  try {
    const response = await fetch('/api/entries');
    if (!response.ok) throw new Error();
    const result = await response.json() as { entries: Entry[] };
    if (revision === readRevision) renderEntries(result.entries);
  } catch {
    if (revision === readRevision) history.textContent = '读取失败，请点击刷新重试。';
  } finally {
    if (revision === readRevision) refresh.disabled = false;
  }
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (save.disabled) return;
  fields.disabled = save.disabled = true;
  notice.textContent = '正在保存…';
  try {
    const response = await fetch('/api/entries', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, title: title.value, content: content.value }),
    });
    if (!response.ok) {
      const result = await response.json();
      notice.textContent = result.error ?? '保存失败，请再试一次。';
      return;
    }
    form.reset();
    id = crypto.randomUUID();
    try { sessionStorage.removeItem(draftKey); } catch { /* Storage may be disabled. */ }
    counter.textContent = '0 / 2000';
    notice.textContent = '记录已保存';
    void loadEntries();
  } catch {
    notice.textContent = '保存结果待确认。可刷新记录核对，或用相同内容重试。';
  } finally {
    fields.disabled = save.disabled = false;
  }
});

refresh.addEventListener('click', loadEntries);
void loadEntries();
