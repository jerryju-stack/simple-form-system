import {
  sections,
  slots,
  missing,
  visible,
  statusText,
  type Answers,
  type Status,
  type Field,
} from '../lib/forms.ts';

type Org = { id: string; name: string };
type User = { id: string; phone: string; role: 'admin' | 'org' };
type Session = { user: User; orgs: Org[] };
type Item = {
  id: string;
  org: string;
  orgId: string;
  status: Status;
  updated: string;
  name: string;
  job: string;
};
type Case = {
  id: string;
  org: string;
  orgId: string;
  status: Status;
  version: number;
  answers: Answers;
  photos: { id: string; slot: string }[];
  history: { action: string; actor: string; stamp: string; section: string; note: string }[];
};
const app = document.querySelector<HTMLElement>('#app')!;
const message = document.querySelector<HTMLElement>('#message')!;
let me: Session,
  org = '',
  items: Item[] = [],
  filter: Status | '' = '',
  search = '',
  current: Case | null = null,
  step = 0,
  dirty = false,
  busy = false,
  accounts: (User & { orgs: Org[] })[] = [];
let timer: ReturnType<typeof setTimeout>,
  acctEdit = '',
  saveHint = '';
const h = (s: unknown) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );
const mark = '<span class="mark" aria-hidden="true"><i></i><i></i><i></i></span>';
const themeControl = () =>
  '<label class="themes"><select aria-label="外观" data-theme-control>' +
  [
    ['system', '跟随系统'],
    ['light', '浅色'],
    ['dark', '深色'],
  ]
    .map(
      ([k, v]) =>
        '<option value="' +
        k +
        '" ' +
        (document.documentElement.dataset.themePreference === k ? 'selected' : '') +
        '>' +
        v +
        '</option>',
    )
    .join('') +
  '</select></label>';
const brand = '<span class="brand">' + mark + '简易填写系统</span>';
const admin = () => me.user.role === 'admin';
const btn = (text: string, act: string, cl = '', extra = '') =>
  `<button type="button" class="${cl}" data-act="${act}" ${extra}>${h(text)}</button>`;
const mask = (p: string) => (p.length === 11 ? p.slice(0, 3) + '••••' + p.slice(-4) : p);
const stamp = (s: string) =>
  new Date(s).toLocaleString('zh-CN', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
const opt = (v: string, title: string, selected: string) =>
  `<option value="${h(v)}" ${v === selected ? 'selected' : ''}>${h(title)}</option>`;
const pill = (s: Status) => `<span class="pill ${s}">${statusText[s]}</span>`;
function say(text: string) {
  clearTimeout(timer);
  message.textContent = text;
  if (text)
    timer = setTimeout(() => {
      message.textContent = '';
    }, 8500);
}
function signin() {
  current = null;
  dirty = false;
  app.innerHTML = `<main class="login"><section class="intro"><header>${brand}${themeControl()}</header><div><div class="paper-art" aria-hidden="true"><i></i><i></i></div><h1>机构人事<br>填报工作台</h1><p>集中填写入职资料、补交签字页，随时查看总部审核进度。</p></div><div></div></section><section class="signin"><h2>账号登录</h2><p class="muted">使用总部开通的手机号和密码登录。</p><form id="signin"><label class="field"><span>手机号码</span><input name="phone" type="tel" inputmode="tel" autocomplete="username" maxlength="11" placeholder="请输入手机号" required></label><label class="field"><span>密码</span><input name="password" type="password" autocomplete="current-password" placeholder="请输入登录密码" required></label><button class="primary">登录工作台</button><p class="login-error" role="alert"></p></form></section></main>`;
}
async function api<T>(path: string, method = 'GET', data?: unknown): Promise<T> {
  const isImage = data instanceof File;
  const response = await fetch('/api/' + path, {
    method,
    headers: method === 'GET' || isImage ? {} : { 'Content-Type': 'application/json' },
    body: method === 'GET' ? undefined : isImage ? data : JSON.stringify(data ?? {}),
  });
  const body = await response.json();
  if (!response.ok) {
    if (response.status === 401 && path !== 'login') signin();
    throw Error(body.error || '请求未完成。');
  }
  return body;
}
function shell(inner: string) {
  return `<header class="top"><div class="wrap">${brand}<div class="account">${themeControl()}<span>${admin() ? '总部管理员' : '机构账号'} · ${mask(me.user.phone)}</span>${btn('退出登录', 'logout')}</div></div></header><main class="wrap main">${inner}</main>`;
}
function orgOptions(all = false) {
  return (all ? opt('', '全部机构', org) : '') + me.orgs.map((o) => opt(o.id, o.name, org)).join('');
}
async function refreshMe() {
  me = await api<Session>('me');
  if (!me.orgs.some((o) => o.id === org)) org = admin() ? '' : (me.orgs[0]?.id ?? '');
}
function setHash(text: string) {
  history.replaceState(null, '', location.pathname + text);
}
async function dashboard() {
  await refreshMe();
  items = await api<Item[]>('cases?org=' + encodeURIComponent(org));
  current = null;
  dirty = false;
  saveHint = '';
  setHash('');
  renderHome();
}
function visibleRows() {
  const q = search.trim().toLowerCase();
  return items.filter(
    (r) =>
      (!filter || r.status === filter) && (!q || [r.name, r.job, r.org].join(' ').toLowerCase().includes(q)),
  );
}
function listMarkup() {
  const rows = visibleRows();
  return rows.length
    ? `<div class="tablewrap"><table class="records"><thead><tr><th>员工姓名</th><th>所属机构</th><th>岗位</th><th>审核状态</th><th>最近更新</th><th></th></tr></thead><tbody>${rows.map((r) => `<tr><td><strong>${h(r.name)}</strong></td><td>${h(r.org)}</td><td>${h(r.job || '—')}</td><td>${pill(r.status)}</td><td>${stamp(r.updated)}</td><td>${btn(admin() && r.status === 'pending' ? '审核' : '打开', 'open', 'link', 'data-id="' + r.id + '"')}</td></tr>`).join('')}</tbody></table></div>`
    : '<div class="empty"><strong>没有符合条件的档案</strong><p>' +
        (!admin() && !items.length ? '点击“新建员工档案”开始填写。' : '可调整机构、状态或搜索条件。') +
        '</p></div>';
}
function renderHome() {
  const actions = admin()
    ? btn('机构与账号', 'manage')
    : btn('新建员工档案', 'new', 'primary', org ? '' : 'disabled');
  app.innerHTML =
    shell(`<div class="heading"><div><h1>${admin() ? '总部审核工作台' : '机构填报工作台'}</h1><p>${admin() ? '查看各机构提交的资料，核对签字页并处理审核。' : '填写整套入职资料，查看审核进度并处理退回件。'}</p></div><div class="actions">${actions}<a class="btn" href="/api/export?org=${encodeURIComponent(org)}">导出已审 Excel</a></div></div>
  <div class="stats">${(Object.keys(statusText) as Status[]).map((s) => `<button class="stat ${filter === s ? 'active' : ''}" data-act="status" data-key="${s}" aria-pressed="${filter === s}"><span>${statusText[s]}</span><strong>${items.filter((r) => r.status === s).length}</strong></button>`).join('')}</div>
  <section class="panel"><div class="sectionbar"><h2>员工档案</h2><span class="help">${admin() && !org ? '全部机构' : h(me.orgs.find((o) => o.id === org)?.name ?? '尚未分配机构')}</span></div><div class="tools"><select id="org" aria-label="选择机构">${orgOptions(admin())}</select><select id="filter" aria-label="筛选状态">${opt('', '全部状态', filter)}${Object.entries(
    statusText,
  )
    .map(([k, v]) => opt(k, v, filter))
    .join(
      '',
    )}</select><input id="search" type="search" aria-label="搜索档案" placeholder="搜索姓名、岗位或机构" value="${h(search)}"></div><div id="rows">${listMarkup()}</div></section><dialog id="create"><form id="create-case"><h2>新建员工档案</h2><p class="help">归属机构：${h(me.orgs.find((o) => o.id === org)?.name)}</p><label class="field"><span>员工姓名</span><input name="name" maxlength="80" required></label><div class="actions">${btn('取消', 'cancel')}<button class="primary">创建并填写</button></div></form></dialog>`);
}
const canEdit = () => !!current && !admin() && ['draft', 'returned'].includes(current.status);
function fieldHtml(f: Field) {
  const v = current!.answers[f.key] ?? '',
    editable = canEdit(),
    ro = editable ? '' : 'readonly',
    dis = editable ? '' : 'disabled';
  const key = `data-key="${h(f.key)}"`;
  let control = '';
  if (f.type === 'select')
    control = `<select ${key} ${dis}>${opt('', '请选择', v)}${f.choices!.map((c) => opt(c, c, v)).join('')}</select>`;
  else if (f.type === 'memo') control = `<textarea ${key} ${ro} maxlength="5000">${h(v)}</textarea>`;
  else
    control = `<input ${key} ${ro} type="${f.type}" ${f.type === 'number' ? 'min="0" step="0.01"' : ''} maxlength="300" value="${h(v)}">`;
  return `<label class="field ${f.type === 'memo' ? 'wide' : ''}"><span>${h(f.key)}${f.required ? ' <em>*</em>' : ''}</span>${control}${f.hint ? '<small>' + h(f.hint) + '</small>' : ''}</label>`;
}
function gap(index: number) {
  const c = current!;
  return missing(
    sections[index],
    c.answers,
    c.photos.map((p) => p.slot),
  );
}
function uploads() {
  const c = current!;
  return slots
    .filter((slot) => slot.section === sections[step].id)
    .map((slot) => {
      const photos = c.photos.filter((p) => p.slot === slot.key);
      return `<div class="upload"><strong>${slot.label}</strong> <small>${slot.required || (slot.key === 'exam' && c.answers['面试形式'] === '笔试') ? '必交' : '如适用'} · 已上传 ${photos.length} 张</small><div class="photos">${photos.map((p, i) => `<span class="thumb"><a href="/api/photos/${p.id}" target="_blank" rel="noopener" title="查看原图"><img alt="${slot.label} ${i + 1}" loading="lazy" src="/api/photos/${p.id}"></a>${canEdit() ? btn('移除', 'remove', 'link', 'data-photo="' + p.id + '"') : ''}</span>`).join('')}</div>${canEdit() ? `<input aria-label="上传${slot.label}" type="file" data-slot="${slot.key}" accept="image/jpeg,image/png,image/webp" multiple>` : ''}</div>`;
    })
    .join('');
}
function renderCase() {
  const c = current!,
    s = sections[step],
    editable = canEdit(),
    lastReturn = c.history.find((e) => e.action === '退回');
  const fields = s.fields.filter((f) => visible(f, c.answers));
  const main = fields.filter((f) => f.required || !s.template);
  const extra = fields.filter((f) => !main.includes(f));
  const review = admin() && c.status === 'pending';
  const gaps = sections.slice(0, 5).map((_, i) => gap(i).length);
  app.innerHTML =
    shell(`<div class="heading"><div>${btn('返回工作台', 'back', 'link')}<h1>${h(c.answers['姓名'])}的入职档案</h1><p>${h(c.org)} · ${pill(c.status)}</p></div><span class="help">已备齐 ${gaps.filter((n) => !n).length} / 5 份材料</span></div>
  ${c.status === 'returned' && lastReturn ? `<div class="notice"><strong>总部退回 · ${h(sections.find((s) => s.id === lastReturn.section)?.title)}</strong><br>${h(lastReturn.note)}</div>` : ''}
  <div class="casegrid"><nav class="panel side" aria-label="入职材料">${sections.map((v, i) => `<button type="button" class="navstep ${i === step ? 'current' : ''}" data-act="step" data-n="${i}"><span>${v.title}</span><span>${i === 5 ? '选填' : gap(i).length ? '待补' : '齐全'}</span></button>`).join('')}</nav><div><section class="panel"><div class="sectionbar"><h2>${s.title}</h2>${s.template ? `<a href="/api/templates/${s.template}">下载空白原表</a>` : ''}</div>
  <div class="fields">${main.map(fieldHtml).join('')}</div>${extra.length ? `<details id="more" ${!editable ? 'open' : ''}><summary>其他填写项目（${extra.length}）</summary><div class="fields">${extra.map(fieldHtml).join('')}</div></details>` : ''}
  ${s.template ? `<div class="divider"></div><h3>照片与签字件</h3><p class="help">${s.id === 'handbook' ? '请上传员工本人誊写、签名并注明日期的完整签收页。' : '请上传包含本人或相关人员签字的清晰页面。'} 点击缩略图可查看原图。每项最多 5 张，每张最多 8 MB。</p>${uploads()}` : ''}
  <div class="foot"><span class="help" id="save-state">${h(editable ? saveHint || '切换材料时会保存当前填写内容。' : '当前版本只读')}</span><div class="actions">${editable ? btn('保存草稿', 'save') : ''}${step < 5 ? btn('下一项', 'next') : ''}${editable ? btn('整套提交', 'submit', 'primary') : ''}</div></div></section>
  ${review ? `<section class="panel review"><h2>总部审核</h2><p class="help">逐份查看填写内容与签字照片，确认后通过整套档案。</p><div class="actions">${btn('退回修改', 'show-return', 'danger')}${btn('审核通过', 'approve', 'primary')}</div><form id="return-form" hidden><div class="divider"></div><label class="field"><span>需修改的材料</span><select name="section">${sections.map((v) => opt(v.id, v.title, s.id)).join('')}</select></label><label class="field"><span>退回原因</span><textarea name="note" maxlength="1000" required placeholder="请指出具体问题，方便原机构修改"></textarea></label><button class="danger">确认退回</button></form></section>` : ''}
  <details class="panel audit"><summary>提交与审核记录（${c.history.length}）</summary><ul>${c.history.map((e) => `<li>${h(e.action)} · ${stamp(e.stamp)} · ${mask(e.actor)} ${h(e.note)}</li>`).join('') || '<li>尚无提交记录</li>'}</ul></details></div></div>`);
  setHash('#case/' + c.id + '/' + s.id);
}
async function openCase(id: string, requested?: string) {
  current = await api<Case>('cases/' + id);
  dirty = false;
  saveHint = '';
  const last = current.status === 'returned' ? current.history.find((e) => e.action === '退回')?.section : '';
  step = Math.max(
    0,
    sections.findIndex((s) => s.id === (requested || last)),
  );
  renderCase();
}
async function saveDraft() {
  if (dirty && canEdit()) {
    current = await api<Case>('cases/' + current!.id, 'PUT', {
      version: current!.version,
      answers: current!.answers,
    });
    dirty = false;
    saveHint = '已保存到本机构草稿';
  }
}
async function manage() {
  await refreshMe();
  accounts = await api('accounts');
  renderManage();
}
function renderManage() {
  const a = accounts.find((x) => x.id === acctEdit),
    checked = new Set(a?.orgs.map((o) => o.id));
  app.innerHTML = shell(
    `<div class="heading"><div>${btn('返回工作台', 'back', 'link')}<h1>机构与账号</h1></div></div><div class="manage"><section class="panel"><h2>机构</h2><ul>${me.orgs.map((o) => '<li>' + h(o.name) + '</li>').join('') || '<li>尚未创建机构</li>'}</ul><form id="org-form"><label class="field"><span>新机构名称</span><input name="name" required maxlength="80"></label><button>添加机构</button></form></section><section class="panel"><h2>机构登录账号</h2><div class="tablewrap"><table class="records"><tbody>${accounts.map((a) => `<tr><td>${h(a.phone)}</td><td>${a.orgs.map((o) => h(o.name)).join('、')}</td><td>${btn('编辑', 'account', 'link', 'data-id="' + a.id + '"')}</td></tr>`).join('')}</tbody></table></div><div class="divider"></div><div class="sectionbar"><h3>${a ? '编辑账号与授权' : '开通新账号'}</h3>${a ? btn('改为新建', 'account', 'link') : ''}</div><form id="account-form"><label class="field"><span>手机号</span><input name="phone" value="${h(a?.phone)}" type="tel" pattern="1[0-9]{10}" required></label><label class="field"><span>${a ? '新密码（选填）' : '初始密码'}</span><input name="password" type="password" autocomplete="new-password" minlength="10" ${a ? '' : 'required'}><small>至少 10 位。换号时留空将生成新密码，并退出旧会话。</small></label><fieldset><legend>可管理的机构</legend>${me.orgs.map((o) => `<label class="check"><input type="checkbox" name="orgs" value="${o.id}" ${checked.has(o.id) ? 'checked' : ''}>${h(o.name)}</label>`).join('')}</fieldset><div class="foot"><button class="primary">${a ? '保存账号修改' : '开通账号'}</button></div></form><p id="issued" class="help"></p></section></div>`,
  );
}
async function run(fn: () => Promise<void>) {
  if (busy) return;
  busy = true;
  app.inert = true;
  try {
    await fn();
  } catch (error) {
    const msg = error instanceof Error ? error.message : '操作失败，请重试。';
    say(msg);
    const loginError = document.querySelector('.login-error');
    if (loginError) loginError.textContent = msg;
  } finally {
    busy = false;
    app.inert = false;
  }
}
app.addEventListener('click', (e) => {
  const el = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-act]');
  if (!el) return;
  void run(async () => {
    const act = el.dataset.act,
      c = current;
    switch (act) {
      case 'logout':
        await saveDraft();
        await api('logout', 'POST');
        org = '';
        search = '';
        filter = '';
        setHash('');
        say('');
        signin();
        break;
      case 'back':
        await saveDraft();
        await dashboard();
        break;
      case 'status':
        filter = filter === el.dataset.key ? '' : (el.dataset.key as Status);
        renderHome();
        break;
      case 'manage':
        acctEdit = '';
        await manage();
        break;
      case 'account':
        acctEdit = el.dataset.id ?? '';
        renderManage();
        break;
      case 'new':
        (document.querySelector('#create') as HTMLDialogElement).showModal();
        break;
      case 'cancel':
        (document.querySelector('#create') as HTMLDialogElement).close();
        break;
      case 'open':
        await openCase(el.dataset.id!);
        break;
      case 'step':
      case 'next':
        await saveDraft();
        step = act === 'next' ? Math.min(5, step + 1) : Number(el.dataset.n);
        renderCase();
        window.scrollTo(0, 0);
        break;
      case 'save':
        await saveDraft();
        renderCase();
        say('草稿已保存');
        break;
      case 'remove':
        if (window.confirm('移除这张照片？')) {
          await saveDraft();
          current = await api('cases/' + c!.id + '/photos', 'DELETE', {
            photo: el.dataset.photo,
            version: current!.version,
          });
          renderCase();
        }
        break;
      case 'submit': {
        await saveDraft();
        const index = sections.findIndex((_, i) => gap(i).length > 0);
        if (index >= 0) {
          step = index;
          renderCase();
          say('请补齐' + sections[index].title + '：' + gap(index).join('、'));
          return;
        }
        if (window.confirm('整套提交总部审核？提交后将锁定本次填写。')) {
          current = await api('cases/' + c!.id + '/submit', 'POST', { version: current!.version });
          renderCase();
          say('已提交总部审核');
        }
        break;
      }
      case 'show-return':
        document.querySelector<HTMLFormElement>('#return-form')!.hidden = false;
        break;
      case 'approve':
        if (window.confirm('已核对全部资料和签字图片，确认审核通过？')) {
          current = await api('cases/' + c!.id + '/approve', 'POST', { version: c!.version });
          renderCase();
          say('审核通过，已纳入导出范围');
        }
        break;
    }
  });
});
app.addEventListener('input', (e) => {
  const el = e.target as HTMLInputElement;
  if (el.id === 'search') {
    search = el.value;
    document.querySelector('#rows')!.innerHTML = listMarkup();
    return;
  }
  if (current && el.dataset.key && canEdit()) {
    current.answers[el.dataset.key] = el.value;
    dirty = true;
    document.querySelector('#save-state')!.textContent = '有待保存的修改';
  }
});
app.addEventListener('change', (e) => {
  const el = e.target as HTMLInputElement;
  if (el.id === 'org') {
    org = el.value;
    void run(dashboard);
    return;
  }
  if (el.id === 'filter') {
    filter = el.value as Status | '';
    renderHome();
    return;
  }
  if (el.dataset.key && sections[step].fields.some((f) => f.when?.[0] === el.dataset.key)) {
    renderCase();
    return;
  }
  if (el.dataset.slot && el.files?.length) {
    const files = Array.from(el.files);
    void run(async () => {
      await saveDraft();
      for (const file of files) {
        if (file.size > 8 * 1024 * 1024) throw Error('每张照片最大为 8 MB。');
        current = await api(
          'cases/' + current!.id + '/photos?slot=' + el.dataset.slot + '&version=' + current!.version,
          'POST',
          file,
        );
        renderCase();
      }
      say('照片已保存');
    });
  }
});
app.addEventListener('submit', (e) => {
  e.preventDefault();
  const form = e.target as HTMLFormElement;
  const b = new FormData(form);
  const data = Object.fromEntries(b);
  void run(async () => {
    if (form.id === 'signin') {
      await api('login', 'POST', data);
      await refreshMe();
      const route = location.hash.split('/');
      if (route[0] === '#case' && route[1]) {
        try {
          await openCase(route[1], route[2]);
        } catch {
          await dashboard();
        }
      } else await dashboard();
      say('');
    }
    if (form.id === 'create-case') {
      const id = (form.dataset.id ??= crypto.randomUUID());
      current = await api('cases', 'POST', { id, org, name: data.name });
      dirty = false;
      saveHint = '';
      step = 0;
      renderCase();
    }
    if (form.id === 'return-form') {
      current = await api('cases/' + current!.id + '/return', 'POST', { ...data, version: current!.version });
      renderCase();
      say('已退回原机构修改');
    }
    if (form.id === 'org-form') {
      await api('orgs', 'POST', data);
      await manage();
      say('机构已添加');
    }
    if (form.id === 'account-form') {
      const result = await api<{ issued?: string }>('accounts', 'POST', {
        ...data,
        id: acctEdit || undefined,
        orgs: b.getAll('orgs'),
      });
      acctEdit = '';
      await manage();
      if (result.issued)
        document.querySelector('#issued')!.textContent =
          '换号完成，请妥善交接本次生成的密码：' + result.issued;
      say('账号设置已保存');
    }
  });
});
window.addEventListener('beforeunload', (e) => {
  if (dirty) {
    e.preventDefault();
    e.returnValue = '';
  }
});
async function init() {
  try {
    await refreshMe();
    const route = location.hash.split('/');
    if (route[0] === '#case' && route[1]) {
      try {
        await openCase(route[1], route[2]);
      } catch {
        await dashboard();
      }
    } else await dashboard();
  } catch {
    signin();
  } finally {
    app.removeAttribute('aria-busy');
  }
}
void init();
