import { zipSync, strToU8 } from 'fflate';
import { sections, visible, type Answers } from './forms.ts';
import type { CaseRow } from './store.ts';

const headers =
  '序号|员工编号|姓名|机构|岗位|上级主管|上级主管职位|招聘来源|推荐人|身份证|出生日期|性别|出生日期|||年龄|退休年龄|户籍所在地|民族|学历|手机号|家庭住址|紧急联系人|紧急联系人电话|开户名|银行卡号|开户行|婚姻状况|生育情况|入职时间|合同起始日|合同签署方（发票抬头）|合同签署次数|合同类型|试用期限|转正日期|试用到期提醒|合同到期日|合同到期提醒|保险类型|上海公积金账号|保险代理公司|社保缴纳地|员工司龄|健康证登记日|健康证到期日|健康证到期提醒|应聘信息登记表|员工信息登记表|合同情况|身份证复印件|毕业证书（高中以上需要）|员工手册阅读签名表|入职薪资信息|不缴纳社保申请（内容全部由员工手写）|面试评估表|岗位基本法确认函|户口本（户主及本人两页）|劳动手册|离职证明/退工单|体检报告|职业道德承诺书|资格证||离职'.split(
    '|',
  );
type Sheet = { name: string; rows: string[][]; merges?: string[]; header: number };
function yearCount(start: string | undefined, end: string) {
  if (!start || !end || end < start) return '';
  return String(
    Number(end.slice(0, 4)) - Number(start.slice(0, 4)) - (end.slice(5) < start.slice(5) ? 1 : 0),
  );
}
function ledger(row: CaseRow, a: Answers, i: number, day: string) {
  const dob = a['出生日期'] ?? '';
  const meta: Answers = {
    序号: String(i + 1),
    机构: row.org,
    身份证: a['身份证号码'],
    年龄: yearCount(dob, day),
    家庭住址: a['通讯地址'],
    开户行: a['开户行及支行'],
    入职时间: a['入职日期'],
    '合同签署方（发票抬头）': a['合同签署方'],
    上海公积金账号: a['公积金账号'],
    员工司龄: yearCount(a['入职日期'], a['离职日期'] || day),
    离职: a['离职日期'],
    应聘信息登记表: '已收',
    员工信息登记表: '已收',
    员工手册阅读签名表: '已收',
    入职薪资信息: '已收',
    面试评估表: '已收',
    身份证复印件: '已收',
    '不缴纳社保申请（内容全部由员工手写）': a['不缴纳社保申请'],
    '毕业证书（高中以上需要）': a['毕业证书'],
    '户口本（户主及本人两页）': a['户口本'],
    '离职证明/退工单': a['离职证明'],
  };
  const values = headers.map((h) => meta[h] ?? a[h] ?? '');
  values.splice(12, 3, ...(dob ? dob.split('-') : ['', '', '']));
  return values;
}
function escapeXml(s: string) {
  return s
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}
function letters(index: number): string {
  return (index >= 26 ? letters(Math.floor(index / 26) - 1) : '') + String.fromCharCode(65 + (index % 26));
}
const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const pkg = 'http://schemas.openxmlformats.org/package/2006/relationships';
export function workbook(records: CaseRow[]) {
  const day = new Date().toISOString().slice(0, 10);
  const parsed = records.map((r) => ({ ...r, a: JSON.parse(r.answers) as Answers }));
  const subhead = Array<string>(headers.length).fill('');
  subhead.splice(12, 3, '年', '月', '日');
  const sheets: Sheet[] = [
    {
      name: '人事档案信息管理表',
      header: 3,
      rows: [['人事档案信息管理表'], headers, subhead, ...parsed.map((r, i) => ledger(r, r.a, i, day))],
      merges: [
        'A1:BM1',
        'M2:O2',
        ...headers.flatMap((h, i) => (h && (i < 12 || i > 14) ? [letters(i) + '2:' + letters(i) + '3'] : [])),
      ],
    },
  ];
  for (const s of sections.filter((s) => s.template)) {
    const fields = s.fields.filter((f) => f.key !== '姓名');
    sheets.push({
      name: s.title,
      header: 1,
      rows: [
        ['机构', '姓名', '员工编号', ...fields.map((f) => f.key), '签字页'],
        ...parsed.map((r) => [
          r.org,
          r.a['姓名'],
          r.a['员工编号'] ?? '',
          ...fields.map((f) => (visible(f, r.a) ? (r.a[f.key] ?? '') : '')),
          '已收',
        ]),
      ],
    });
  }
  const archive: Record<string, Uint8Array> = {};
  const put = (path: string, value: string) => {
    archive[path] = strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' + value);
  };
  put(
    '_rels/.rels',
    '<Relationships xmlns="' +
      pkg +
      '"><Relationship Id="rId1" Type="' +
      rel +
      '/officeDocument" Target="xl/workbook.xml"/></Relationships>',
  );
  put(
    'xl/workbook.xml',
    '<workbook xmlns="' +
      main +
      '" xmlns:r="' +
      rel +
      '"><sheets>' +
      sheets
        .map(
          (s, i) =>
            '<sheet name="' + escapeXml(s.name) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>',
        )
        .join('') +
      '</sheets></workbook>',
  );
  put(
    'xl/_rels/workbook.xml.rels',
    '<Relationships xmlns="' +
      pkg +
      '">' +
      sheets
        .map(
          (_, i) =>
            '<Relationship Id="rId' +
            (i + 1) +
            '" Type="' +
            rel +
            '/worksheet" Target="worksheets/sheet' +
            (i + 1) +
            '.xml"/>',
        )
        .join('') +
      '</Relationships>',
  );
  put(
    '[Content_Types].xml',
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      sheets
        .map(
          (_, i) =>
            '<Override PartName="/xl/worksheets/sheet' +
            (i + 1) +
            '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>',
        )
        .join('') +
      '</Types>',
  );
  for (const [i, s] of sheets.entries()) {
    const xml = s.rows
      .map(
        (row, y) =>
          '<row r="' +
          (y + 1) +
          '">' +
          row
            .map((v, x) =>
              v
                ? '<c r="' +
                  letters(x) +
                  (y + 1) +
                  '" t="inlineStr"><is><t xml:space="preserve">' +
                  escapeXml(v) +
                  '</t></is></c>'
                : '',
            )
            .join('') +
          '</row>',
      )
      .join('');
    const merges = s.merges
      ? '<mergeCells count="' +
        s.merges.length +
        '">' +
        s.merges.map((r) => '<mergeCell ref="' + r + '"/>').join('') +
        '</mergeCells>'
      : '';
    put(
      'xl/worksheets/sheet' + (i + 1) + '.xml',
      '<worksheet xmlns="' +
        main +
        '"><sheetViews><sheetView workbookViewId="0"><pane ySplit="' +
        s.header +
        '" topLeftCell="A' +
        (s.header + 1) +
        '" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="' +
        Math.max(...s.rows.slice(0, 3).map((r) => r.length)) +
        '" width="22" customWidth="1"/></cols><sheetData>' +
        xml +
        '</sheetData>' +
        merges +
        '</worksheet>',
    );
  }
  return Buffer.from(zipSync(archive, { level: 5 }));
}
