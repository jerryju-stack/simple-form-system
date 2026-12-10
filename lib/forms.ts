export type Field = {
  key: string;
  type: 'text' | 'date' | 'number' | 'select' | 'memo';
  required?: boolean;
  choices?: string[];
  hint?: string;
  when?: [string, string[]];
};
export type Answers = Record<string, string>;
export type Section = { id: string; title: string; template?: string; fields: Field[] };
const field = (key: string, type: Field['type'] = 'text', required = false): Field => ({
  key,
  type,
  required,
});
const required = (key: string) => field(key, 'text', true);
const text = (keys: string) => keys.split('、').map((key) => field(key));
const date = (key: string, must = false) => field(key, 'date', must);
const choose = (key: string, choices: string, must = false): Field => ({
  key,
  type: 'select',
  choices: choices.split('、'),
  required: must,
});
const memo = (key: string, hint: string, must = false): Field => ({
  key,
  type: 'memo',
  hint,
  required: must,
});
const when = (item: Field, key: string, values: string): Field => ({
  ...item,
  when: [key, values.split('、')],
});
export const ratings =
  '工作经验、专业技术水平、岗位认知度、职业发展潜力、学历背景、形象气质、语言表达能力、沟通协调能力、应聘动机、企业文化适应性、岗位匹配度'.split(
    '、',
  );
const family = memo('家庭主要成员', '每人一行，填写姓名、称谓、年龄、教育程度；没有可填“无”。');
const education = memo(
  '教育及学习培训经历',
  '每段一行，填写时间、学校或培训单位、专业、成绩或奖惩、证明人及电话。',
);
const jobs = memo('工作履历', '每段一行，填写单位、任职时间、职位、月薪、离职原因、业绩、证明人及电话。');
export const sections: Section[] = [
  {
    id: 'application',
    title: '应聘信息登记表',
    template: 'application',
    fields: [
      required('姓名'),
      required('申请职位'),
      required('手机号'),
      required('身份证号码'),
      choose('性别', '男、女', true),
      date('出生日期', true),
      ...text(
        '籍贯、民族、学历、政治面貌、婚姻状况、健康状况、身高、体重、邮箱、通讯地址、通讯邮编、紧急联系人、紧急联系人电话、专业技术职称、住房状况',
      ),
      family,
      education,
      jobs,
      memo('主要培训经历', '每段一行，填写内容、时间、地点和培训人。'),
      ...text('个人特长、兴趣爱好、期望月薪、要求福利'),
      date('可报到日期'),
      memo('岗位胜任说明', '简述与申请岗位有关的技能和经验。'),
      field('亲友任职情况'),
      date('应聘填表日期', true),
    ],
  },
  {
    id: 'interview',
    title: '面试评估表',
    template: 'interview',
    fields: [
      field('曾用名'),
      field('申请部门'),
      date('面试日期', true),
      choose('面试形式', '面谈、笔试、专业测试、组合面试', true),
      when(required('测试方式及成绩'), '面试形式', '笔试、专业测试、组合面试'),
      ...ratings.map((key) => choose(key, '1、2、3、4、5', true)),
      memo('评分说明', '如需逐项说明，可每行写一个指标。'),
      memo('总体书面评估意见', '填写对该应聘者的综合评价。', true),
      choose('部门评估建议', '建议录用、建议推荐其他部门、淘汰', true),
      when(required('推荐部门'), '部门评估建议', '建议推荐其他部门'),
      choose('人力资源部建议', '建议录用、建议淘汰、双方协商', true),
      when(required('协商结果'), '人力资源部建议', '双方协商'),
      ...text('参评人、用人部门经理、招聘专员'),
    ],
  },
  {
    id: 'employee',
    title: '员工信息登记表',
    template: 'employee',
    fields: [
      required('姓名'),
      required('身份证号码'),
      required('手机号'),
      date('出生日期', true),
      choose('性别', '男、女', true),
      required('户口地址'),
      required('通讯地址'),
      ...text(
        '户口邮编、通讯邮编、户籍所在地、出生地、民族、婚姻状况、政治面貌、健康状况、血型、身高、体重、个人特长、学历、专业、毕业学校、外语及程度、家庭电话',
      ),
      required('紧急联系人'),
      required('紧急联系人电话'),
      date('参加工作时间'),
      field('配偶资料'),
      memo('子女资料', '每人一行，填写姓名和出生日期。'),
      education,
      jobs,
      memo('主要社会关系', '每人一行，填写称谓、姓名、单位及职务、地址、电话和邮编。'),
      field('亲友任职情况'),
      field('招聘来源'),
      field('推荐人'),
      date('员工登记日期', true),
    ],
  },
  {
    id: 'salary',
    title: '入职薪资信息',
    template: 'salary',
    fields: [
      required('岗位'),
      date('入职日期', true),
      required('招聘来源'),
      field('推荐人'),
      choose('岗位类别', '照护师、非照护师', true),
      when(choose('照护师等级', '初级、中级、高级', true), '岗位类别', '照护师'),
      when(field('月基本工资', 'number', true), '岗位类别', '照护师'),
      when(field('总部护理总监面试结果'), '岗位类别', '照护师'),
      ...['试用期基本工资', '试用期绩效', '试用期其他', '转正基本工资', '转正绩效', '转正其他'].map(
        (key, i) => when(field(key, 'number', i === 0 || i === 3), '岗位类别', '非照护师'),
      ),
      choose('缴纳社保', '是、否', true),
      when(required('社保缴纳地'), '缴纳社保', '是'),
      choose('缴纳公积金', '是、否', true),
      when(required('公积金账号'), '缴纳公积金', '是'),
      required('开户名'),
      required('开户行及支行'),
      required('银行卡号'),
      field('薪资备注'),
    ],
  },
  {
    id: 'handbook',
    title: '员工手册阅读签名',
    template: 'handbook',
    fields: [required('手册签署人'), date('手册签署日期', true), field('手册版本'), field('签收备注')],
  },
  {
    id: 'ledger',
    title: '台账补充资料',
    fields: [
      ...text(
        '员工编号、上级主管、上级主管职位、退休年龄、生育情况、合同签署方、合同签署次数、合同类型、试用期限、保险类型、保险代理公司',
      ),
      date('合同起始日'),
      date('转正日期'),
      date('合同到期日'),
      date('健康证登记日'),
      date('健康证到期日'),
      date('离职日期'),
      ...text(
        '试用到期提醒、合同到期提醒、健康证到期提醒、合同情况、毕业证书、不缴纳社保申请、岗位基本法确认函、户口本、劳动手册、离职证明、体检报告、职业道德承诺书、资格证',
      ),
    ],
  },
];
export const slots = [
  ...sections
    .filter((s) => s.template)
    .map((s) => ({ key: s.id + 'Sign', section: s.id, label: '签字页照片', required: true })),
  { key: 'portrait', section: 'application', label: '应聘人照片', required: true },
  { key: 'front', section: 'salary', label: '身份证人像面', required: true },
  { key: 'back', section: 'salary', label: '身份证国徽面', required: true },
  { key: 'exam', section: 'interview', label: '笔试试卷及成绩照片', required: false },
];
export const statusText = { draft: '草稿', pending: '待总部审核', returned: '待修改', approved: '已通过' };
export type Status = keyof typeof statusText;
export function visible(f: Field, answers: Answers) {
  return !f.when || f.when[1].includes(answers[f.when[0]] ?? '');
}
export function missing(section: Section, answers: Answers, photos: string[]) {
  const fields = section.fields
    .filter((f) => visible(f, answers) && f.required && !answers[f.key]?.trim())
    .map((f) => f.key);
  const files = slots
    .filter(
      (s) =>
        s.section === section.id &&
        (s.required || (s.key === 'exam' && answers['面试形式'] === '笔试')) &&
        !photos.includes(s.key),
    )
    .map((s) => s.label);
  return [...fields, ...files];
}
export function cleanAnswers(input: unknown): Answers {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('填写内容格式有误。');
  const result: Answers = {};
  for (const f of sections.flatMap((s) => s.fields)) {
    const v = (input as Answers)[f.key];
    if (v === undefined || v === '') continue;
    if (typeof v !== 'string' || v.length > (f.type === 'memo' ? 5000 : 300))
      throw new Error(f.key + ' 内容过长或格式有误。');
    const value = v.trim();
    if (!value) continue;
    if (f.choices && !f.choices.includes(value)) throw new Error('请选择有效的' + f.key + '。');
    if (
      f.type === 'date' &&
      (!/^\d{4}-\d{2}-\d{2}$/.test(value) ||
        !Number.isFinite(Date.parse(value)) ||
        new Date(value).toISOString().slice(0, 10) !== value)
    )
      throw new Error(f.key + ' 日期有误。');
    if (f.type === 'number' && (!/^\d+(\.\d{1,2})?$/.test(value) || Number(value) > 1e9))
      throw new Error(f.key + ' 请填写非负金额，最多两位小数。');
    result[f.key] = value;
  }
  for (const f of sections.flatMap((s) => s.fields)) if (!visible(f, result)) delete result[f.key];
  return result;
}
