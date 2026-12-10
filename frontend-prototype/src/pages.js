export const navGroups = [
  {
    label: '家庭与档案',
    items: [
      ['/', '家庭首页'],
      ['/family', '家庭与成员'],
      ['/family/roles', '角色与共享授权'],
      ['/profile', '成员健康档案'],
    ],
  },
  {
    label: '报告解读',
    items: [
      ['/reports', '报告列表'],
      ['/reports/upload', '报告上传'],
      ['/reports/confirm', 'OCR 确认'],
      ['/reports/interpretation', '报告解读'],
    ],
  },
  {
    label: '用药管理',
    items: [
      ['/medications', '药品清单'],
      ['/medications/instructions', '医嘱录入与确认'],
      ['/medications/calendar', '服药日历'],
      ['/medications/checkins', '今日打卡'],
      ['/medications/adherence', '用药依从性'],
    ],
  },
  {
    label: '日常监测',
    items: [
      ['/metrics', '监测概览'],
      ['/metrics/entry', '监测录入'],
      ['/metrics/trends', '监测趋势'],
      ['/metrics/abnormal', '异常记录'],
    ],
  },
  {
    label: '慢病随访',
    items: [
      ['/follow-ups', '慢病计划'],
      ['/follow-ups/calendar', '监测日历'],
      ['/follow-ups/tasks', '复查任务'],
      ['/follow-ups/questionnaire', '随访问卷'],
      ['/follow-ups/summary', '随访摘要'],
    ],
  },
  {
    label: '汇总与系统',
    items: [
      ['/weekly', '健康周报'],
      ['/visit-package', '就诊资料包'],
      ['/agent', 'Agent 任务入口'],
      ['/agent/result', 'Agent 任务结果'],
      ['/tech-view', '技术视图'],
      ['/states', '状态与风险验收'],
      ['/error', '错误页'],
      ['/403', '无权限页'],
      ['/404', '404 页面'],
      ['/login', '登录'],
    ],
  },
]

export const routeAliases = {
  '': '/',
}

const reportNav = [
  ['/reports', '报告列表'],
  ['/reports/upload', '报告上传'],
  ['/reports/confirm', 'OCR 确认'],
  ['/reports/interpretation', '报告解读'],
]
const medicationNav = [
  ['/medications', '药品清单'],
  ['/medications/instructions', '医嘱确认'],
  ['/medications/calendar', '服药日历'],
  ['/medications/checkins', '今日打卡'],
  ['/medications/adherence', '依从性'],
]
const metricNav = [
  ['/metrics', '监测概览'],
  ['/metrics/entry', '监测录入'],
  ['/metrics/trends', '监测趋势'],
  ['/metrics/abnormal', '异常记录'],
]
const followupNav = [
  ['/follow-ups', '慢病计划'],
  ['/follow-ups/calendar', '监测日历'],
  ['/follow-ups/tasks', '复查任务'],
  ['/follow-ups/questionnaire', '随访问卷'],
  ['/follow-ups/summary', '随访摘要'],
]

function subnav(items, current) {
  return `<nav class="subnav" aria-label="页面分区">${items
    .map(
      ([route, label]) =>
        `<a href="#${route}"${route === current ? ' aria-current="page"' : ''}>${label}</a>`,
    )
    .join('')}</nav>`
}

function steps(items, current) {
  return `<ol class="stepper" aria-label="流程步骤">${items
    .map((item, index) => {
      const className = index === current ? 'is-current' : index < current ? 'is-done' : ''
      return `<li class="${className}"${index === current ? ' aria-current="step"' : ''}>${item}</li>`
    })
    .join('')}</ol>`
}

function page(title, description, body, kicker = 'FE-00 低保真页面') {
  return `
    <header class="page-heading">
      <div>
        <span class="page-kicker">${kicker}</span>
        <h1>${title}</h1>
        <p>${description}</p>
      </div>
      <span class="prototype-stamp">合成原型 · 示例数据</span>
    </header>
    ${body}`
}

function action(route, label, style = 'button-secondary') {
  return `<a class="button ${style}" href="#${route}">${label}</a>`
}

function table(headers, rows, label = '示例数据表') {
  return `<div class="table-wrap"><table aria-label="${label}"><thead><tr>${headers
    .map((header) => `<th scope="col">${header}</th>`)
    .join('')}</tr></thead><tbody>${rows
    .map(
      (row) =>
        `<tr>${row
          .map((cell, index) => `<td data-label="${headers[index]}">${cell}</td>`)
          .join('')}</tr>`,
    )
    .join('')}</tbody></table></div>`
}

function note(text, kind = 'info') {
  return `<p class="${kind}-note">${text}</p>`
}

const fixtureNote = note(
  '人物仅引用 test_data/zhang_family.json 中的合成演示数据；其他字段均为布局占位，不是真实业务记录。',
)
const stateHint = `
  <div class="panel panel-wire">
    <h3>本页状态入口</h3>
    <p class="panel-meta">加载 / 空 / 错误 / 无权限 / 超时 / 部分成功；恢复动作见 IA 第 6 节与 FLOWS 流程图。</p>
    ${action('/states', '查看通用状态布局', 'button-quiet')}
  </div>`

export const pages = {
  '/login': page(
    '登录与授权提示',
    '此页只展示身份和会话入口布局，不实现假登录，不建立真实会话。',
    `<section class="split-2">
      <div class="panel">
        <h2>身份选择</h2>
        <div class="form-grid">
          <div class="field field-full">
            <label for="login-role">身份（示例选择）</label>
            <select id="login-role"><option>本人</option><option>家庭照护者</option><option>演示管理员</option></select>
            <span class="field-hint">演示管理员不能绕过成员授权。</span>
          </div>
          <div class="field field-full">
            <label for="login-session">会话状态</label>
            <input id="login-session" readonly value="未登录 · 合成原型，不提交凭据" />
          </div>
        </div>
        <div class="action-row">${action('/', '进入合成原型（不建立会话）', '')}</div>
      </div>
      <div class="stack">
        ${note('登录失效、授权范围不足或授权撤销时，应清理受限内容并进入相应提示，不保留旧成员数据。', 'permission')}
        <div class="panel panel-wire"><h3>后续真实能力</h3><p>认证 API、令牌校验、退出和重新鉴权均待契约与后端实现。</p></div>
      </div>
    </section>`,
    '账户与数据边界',
  ),

  '/': page(
    '张家 · 家庭首页',
    '当前成员：张建国（父亲）· 合成演示数据。聚合今日任务、风险和最近报告，各模块独立处理失败。',
    `${fixtureNote}
    <section class="grid grid-4">
      <article class="panel"><span class="eyebrow">今日用药</span><h2>示例数据</h2><p>服药计划与打卡占位</p>${action('/medications/checkins', '查看今日打卡')}</article>
      <article class="panel"><span class="eyebrow">今日监测</span><h2>示例数据</h2><p>监测任务与来源占位</p>${action('/metrics/entry', '进入监测录入')}</article>
      <article class="panel"><span class="eyebrow">待复查</span><h2>示例任务</h2><p>仅展示用户确认后的任务位置</p>${action('/follow-ups/tasks', '查看复查任务')}</article>
      <article class="panel"><span class="eyebrow">最近报告</span><h2>示例文件</h2><p>报告状态与确认入口占位</p>${action('/reports', '查看报告列表')}</article>
    </section>
    <section class="grid grid-2">
      <article class="panel">
        <div class="panel-title"><h2>风险提醒</h2><span class="risk-label risk-attention">建议关注，可咨询医生</span></div>
        <p>示例数据：此处展示后端返回的风险等级、规则来源和对应行动，不由前端推断。</p>
        <div class="urgent-note"><strong>建议尽快就医</strong><p>建议尽快联系医生或前往医疗机构评估。</p><small>urgent 标签与正文布局示例，并非当前成员风险结果。</small></div>
      </article>
      <article class="panel">
        <h2>连续健康路径</h2>
        <ol class="timeline">
          <li><strong>报告确认与解读</strong><span>示例步骤 · 查看原文字段与依据</span></li>
          <li><strong>复查任务</strong><span>示例步骤 · 用户确认后进入首页和日历</span></li>
          <li><strong>周报与资料包</strong><span>示例步骤 · 每项汇总可回到原记录</span></li>
        </ol>
        <div class="action-row">${action('/reports/upload', '开始报告场景', '')}${action('/weekly', '查看周报布局')}</div>
      </article>
    </section>
    ${stateHint}`,
    '家庭全周期总览',
  ),

  '/family': page(
    '家庭与成员管理',
    '建立家庭、维护成员并查看各自独立授权。合成人物来自已登记 fixture。',
    `${fixtureNote}
    <section class="panel">
      <div class="panel-title"><h2>张家</h2><span class="tag tag-simulated">合成演示数据</span></div>
      <dl class="definition-grid"><div><dt>family.name</dt><dd>张家</dd></div><div><dt>fixture_id</dt><dd>demo-zhang-family</dd></div></dl>
    </section>
    ${table(
      ['成员', '家庭角色', '演示角色', '共享范围'],
      [
        ['张建国 · 62 岁', '父亲', '本人', '示例：本人确认后授权张明查看报告／监测及协助任务'],
        ['李秀兰 · 58 岁', '母亲', '本人', '单独授权；父亲的授权不能代替母亲'],
        ['张明 · 32 岁', '儿子', '照护者', '只能访问明确授权的成员与数据范围'],
      ],
      '张家合成成员列表',
    )}
    <div class="action-row">${action('/family/roles', '管理角色与共享授权', '')}${action('/profile', '查看父亲健康档案')}</div>
    ${stateHint}`,
    '家庭与数据权限',
  ),

  '/family/roles': page(
    '角色与共享授权',
    '按成员、角色和数据范围授权；撤销需确认，撤销后读取、导出与通知立即失效。',
    `<section class="grid grid-3">
      <article class="panel"><h2>本人</h2><p>管理自己的健康数据，并确认共享范围。</p><span class="tag">数据所有者</span></article>
      <article class="panel"><h2>家庭照护者</h2><p>只访问成员明确授权的报告、监测或协助任务。</p><span class="tag">受限访问</span></article>
      <article class="panel"><h2>演示管理员</h2><p>只管理合成演示环境，不能绕过成员授权。</p><span class="tag">无特权读取</span></article>
    </section>
    ${table(
      ['成员', '照护者', '报告', '监测', '协助任务', '导出'],
      [
        ['张建国', '张明', '示例：已授权', '示例：已授权', '示例：已授权', '下载时重新鉴权'],
        ['李秀兰', '独立设置', '单独授权', '单独授权', '单独授权', '单独鉴权'],
      ],
      '角色共享范围示例',
    )}
    <section class="panel">
      <h2>撤销授权确认</h2>
      <p>示例确认文案：撤销后将清理对应成员的页面与缓存数据，停止通知，并拒绝后续读取和导出。</p>
      <label class="checkbox-line"><input type="checkbox" /> 我已理解撤销影响（原型复选框）</label>
      <div class="action-row">${action('/403', '演示撤销后的无权限页', 'button-danger')}${action('/family', '返回成员管理')}</div>
    </section>`,
    '最小权限与可撤销共享',
  ),

  '/profile': page(
    '张建国 · 成员健康档案',
    '汇集基础信息、既有档案标签、报告、医嘱、指标、过敏和历史任务；所有条目可回到原始来源。',
    `${fixtureNote}
    <section class="grid grid-3">
      <article class="panel"><h2>基础信息</h2><p>62 岁 · 父亲</p><span class="tag tag-simulated">合成演示数据</span></article>
      <article class="panel"><h2>既有档案标签</h2><p>高血压、血脂异常</p><small>合成既往档案设定，不是模型确诊。</small></article>
      <article class="panel"><h2>过敏信息</h2><p class="placeholder">示例数据：待已确认档案提供</p></article>
    </section>
    ${table(
      ['档案模块', '内容位置', '来源要求'],
      [
        ['报告', '示例：已确认报告列表占位', '未确认 OCR 字段不得进入正式档案'],
        ['医嘱', '示例：原医嘱与确认记录占位', '不凭对话写入或调整'],
        ['指标', '示例：测量值、单位、时间与来源占位', '缺单位明确标未知'],
        ['历史任务', '示例：报告／用药／监测／随访任务占位', '只显示当前成员授权范围内记录'],
      ],
      '健康档案模块布局',
    )}
    <div class="action-row">${action('/reports/interpretation', '查看报告解读布局', '')}${action('/follow-ups/tasks', '查看历史任务')}</div>
    ${stateHint}`,
    '连续、可追溯的成员档案',
  ),

  '/reports': page(
    '体检报告列表',
    '按当前授权成员展示报告、上传状态和人工确认状态；越权文件不泄露元数据。',
    `${subnav(reportNav, '/reports')}
    <section class="action-row">${action('/reports/upload', '上传合成报告', '')}</section>
    ${table(
      ['报告', '成员', '任务状态', '下一步'],
      [
        ['父亲体检报告 · 示例文件', '张建国 · 合成演示数据', '<span class="task-status">need_confirmation · 示例状态</span>', action('/reports/confirm', '进入 OCR 确认')],
        ['历史报告 · 示例空位', '待真实授权记录', '<span class="task-status">待真实任务状态</span>', action('/reports/interpretation', '查看解读布局')],
      ],
      '报告列表示例',
    )}
    ${note('空状态：暂无报告时显示上传入口。加载、错误、超时、部分成功与无权限均按通用状态矩阵处理。')}
    ${stateHint}`,
    '场景一 · 报告解读',
  ),

  '/reports/upload': page(
    '上传父亲报告',
    '选择已授权成员与合成文件，展示多页上传和 OCR 进度；此原型不读取或上传文件。',
    `${subnav(reportNav, '/reports/upload')}
    ${steps(['选择成员与文件', '上传与解析', 'OCR 对照确认', '解读与复查'], 0)}
    <section class="split-2">
      <div class="panel">
        <h2>上传信息</h2>
        <div class="form-grid">
          <div class="field field-full"><label for="report-member">member_id · 已授权成员</label><input id="report-member" readonly value="张建国（父亲）· 合成演示数据" /></div>
          <div class="field field-full"><label for="report-family">family_id</label><input id="report-family" readonly value="张家 · 示例字段，真实 ID 待后端返回" /></div>
          <div class="field field-full"><label for="report-file">file · 合成报告文件</label><input id="report-file" type="file" aria-describedby="file-hint" /><span id="file-hint" class="field-hint">原型文件控件不触发上传；真实演示必须使用带合成水印的文件。</span></div>
        </div>
        <div class="action-row">${action('/reports/confirm', '下一步：OCR 确认（原型跳转）', '')}</div>
      </div>
      <div class="stack">
        <div class="panel"><div class="panel-title"><h2>解析进度</h2><span class="task-status">processing · 示例状态</span></div><div class="progress-track" role="img" aria-label="示例解析进度条，不是真实进度"><div class="progress-value"></div></div><p>多页文件逐页显示 uploaded / processing / need_confirmation / completed / failed。</p></div>
        ${note('失败／超时：显示 request_id，查询原任务后重试，不重复创建报告。部分成功：仅重试失败页，保留可用页。')}
        ${note('无权限：清理已选文件和旧成员内容，进入 403；不得显示越权文件信息。', 'permission')}
      </div>
    </section>`,
    '场景一 · 报告上传与 OCR',
  ),

  '/reports/confirm': page(
    'OCR 原文与字段确认',
    '每个字段对照原文页码／位置与置信度；低置信度和缺单位必须人工处理，未确认不入正式档案。',
    `${subnav(reportNav, '/reports/confirm')}
    ${steps(['选择成员与文件', '上传与解析', 'OCR 对照确认', '解读与复查'], 2)}
    <div class="action-row"><span class="task-status">need_confirmation · 示例状态</span><span class="tag tag-simulated">合成原型 · 非真实 OCR 结果</span></div>
    <section class="split-2">
      <div class="original-document" aria-label="报告原文线框">
        <span class="eyebrow">原文预览 · 第 1 页 · 示例数据</span>
        <h2>父亲体检报告（示例文件）</h2>
        <div class="document-line">指标名称：示例数据</div>
        <div class="document-line">医学数值：示例数值 / 示例单位</div>
        <div class="document-line document-highlight">待确认区域：原文模糊，页码与 bbox 位置占位</div>
        <div class="document-line">参考区间：示例数据，未识别时不推断</div>
        <p class="panel-meta">真实实现须保留页码、原文位置和用户修正记录。</p>
      </div>
      <div class="panel">
        <h2>结构化字段</h2>
        <div class="form-grid">
          <div class="field field-full"><label for="ocr-name">指标名称</label><input id="ocr-name" readonly value="示例指标名称 · 对照第 1 页位置" /><span class="field-hint">置信度：示例状态，非真实识别结果</span></div>
          <div class="field"><label for="ocr-value">数值</label><input id="ocr-value" readonly value="示例数值" /></div>
          <div class="field"><label for="ocr-unit">单位</label><input id="ocr-unit" value="单位缺失，需人工确认" /><span class="field-hint confidence-low">低置信度（示例状态）· 不得静默补单位</span></div>
          <div class="field field-full"><label for="ocr-range">参考区间</label><input id="ocr-range" readonly value="示例数据 · 无依据时保留未知" /></div>
          <div class="field field-full"><label for="ocr-correction">人工修正记录</label><textarea id="ocr-correction" placeholder="示例数据：填写对照原文后的修正说明；不会保存"></textarea></div>
        </div>
        <label class="checkbox-line"><input type="checkbox" /> 我已对照原文（仅展示确认控件）</label>
      </div>
    </section>
    ${note('确认失败或超时：保持 need_confirmation，不写入正式档案；查询确认状态后重试。')}
    <div class="action-row">${action('/reports/interpretation', '确认后查看解读布局（原型跳转）', '')}${action('/reports/upload', '返回上传')}</div>`,
    '场景一 · 人工确认是入档前提',
  ),

  '/reports/interpretation': page(
    '报告解读与复查确认',
    '展示结构化结果、依据、趋势和不确定项的布局；下列内容不是模型结论，也没有真实 Agent 调用。',
    `${subnav(reportNav, '/reports/interpretation')}
    ${steps(['选择成员与文件', '上传与解析', 'OCR 对照确认', '解读与复查'], 3)}
    <div class="action-row"><span class="risk-label risk-attention">建议关注，可咨询医生</span><span class="tag">risk_level：示例标签</span><span class="tag">need_human_review：待真实返回</span></div>
    <section class="grid grid-2">
      <article class="panel"><h2>summary · 摘要</h2><p class="placeholder">示例字段布局，不是 Agent 输出；待 summary 结构化字段</p><h3>findings[] · 发现</h3><p>异常仅描述指标与参考范围，不写成“已患某病”。</p><h3>uncertainties[] · 不确定项</h3><p>示例数据：缺单位、模糊字段或无历史须明确列出。</p></article>
      <article class="panel"><h2>evidence[] · 医学依据</h2>${table(['字段', '布局占位'], [['source_id', '待真实来源 ID'], ['title / section', '待真实标题与章节'], ['excerpt / url', '待真实摘录与链接']], '依据字段布局')}${note('无依据不生成结论。模型或知识无可靠结果时：暂时无法生成可靠结果，请稍后重试或咨询医生/药师。')}</article>
    </section>
    <section class="split-2">
      <div class="panel"><div class="panel-title"><h2>历史趋势</h2><span class="tag">示例趋势 · 非真实计算</span></div><div class="chart-frame"><svg viewBox="0 0 800 260" role="img" aria-label="报告历史趋势线框，示例数据非真实计算"><path d="M70 30V210H760" fill="none" stroke="#71827F" stroke-width="2"/><path d="M90 170L250 130L410 155L570 85L730 105" fill="none" stroke="#0F766E" stroke-width="5"/><g fill="#2563EB"><circle cx="90" cy="170" r="7"/><circle cx="250" cy="130" r="7"/><circle cx="410" cy="155" r="7"/><circle cx="570" cy="85" r="7"/><circle cx="730" cy="105" r="7"/></g><text x="70" y="245" fill="#49615E">时间（示例）</text><text x="610" y="245" fill="#49615E">数值（示例单位）</text></svg></div><p>无历史时显示“暂无历史”，不绘制曲线；趋势由代码计算。</p></div>
      <div class="panel"><h2>actions[] · 复查事项</h2><p>示例数据：展示用户可选择的复查事项与既有计划日期，不自动改变医嘱。</p><div class="permission-note"><strong>该结果需要医生或药师确认</strong><p>need_human_review=true 时此提示不可隐藏。</p></div><label class="checkbox-line"><input type="checkbox" /> 用户确认复查事项（原型控件）</label><div class="action-row">${action('/follow-ups/tasks', '确认后进入复查任务', '')}</div><small>真实创建失败／超时不显示完成，查询原任务后重试。</small></div>
    </section>`,
    '场景一 · 解读、依据与复查闭环',
  ),

  '/medications': page(
    '药品清单',
    '药品与医嘱必须保留原始来源和确认状态；跨成员不能修改，不提供自动改药、停药或续方入口。',
    `${subnav(medicationNav, '/medications')}
    <div class="action-row">${action('/medications/instructions', '录入并核对医嘱', '')}</div>
    ${table(
      ['药品／医嘱', '成员', '来源', '确认状态'],
      [
        ['示例药品名称 · 不代表真实用药', '张建国 · 合成演示数据', '示例：已确认医嘱位置', '<span class="task-status">待真实确认状态</span>'],
        ['示例医嘱条目', '当前授权成员', '原医嘱占位', '缺剂量／疗程时返回补充'],
      ],
      '药品与医嘱清单布局',
    )}
    <div class="grid grid-2"><div class="panel"><h2>允许</h2><ul class="list-check"><li>查看原医嘱和确认记录</li><li>由已确认医嘱生成计划</li><li>记录 taken / missed / skipped</li></ul></div><div class="panel"><h2>禁止</h2><ul class="list-check"><li>自动确诊、开药或改剂量</li><li>自动停药、续方或调整医嘱</li><li>推断缺失剂量或疗程</li></ul></div></div>
    ${stateHint}`,
    '场景二 · 用药管理',
  ),

  '/medications/instructions': page(
    '医嘱录入与确认',
    '保留原医嘱，完成名称标准化、规则初筛和人工确认；高风险问题必须转医生或药师。',
    `${subnav(medicationNav, '/medications/instructions')}
    ${steps(['录入原医嘱', '用户核对', '规则初筛', '人工复核／确认计划'], 1)}
    <section class="split-2">
      <div class="panel">
        <h2>原医嘱</h2>
        <div class="form-grid">
          <div class="field field-full"><label for="med-name">药品名称</label><input id="med-name" readonly value="示例药品名称 · 不代表真实用药" /></div>
          <div class="field field-full"><label for="med-original">原医嘱原文</label><textarea id="med-original" readonly>示例数据：完整医嘱原文占位；真实内容须由用户核对。</textarea></div>
          <div class="field"><label for="med-dose">dosage · 剂量</label><input id="med-dose" readonly value="待已确认医嘱提供；禁止推断" /></div>
          <div class="field"><label for="med-duration">疗程</label><input id="med-duration" readonly value="示例字段：缺失时返回补充" /></div>
          <div class="field field-full"><label for="med-standard">名称标准化</label><input id="med-standard" readonly value="示例布局：保留原名与标准化结果，不自动改药" /></div>
        </div>
        <label class="checkbox-line"><input type="checkbox" /> instruction_confirmed：已核对原医嘱（原型控件）</label>
      </div>
      <div class="stack">
        <div class="panel"><h2>规则初筛</h2><p class="placeholder">示例状态：重名药／重复用药／过敏／缺失医嘱检查位置</p><p>模型只能解释规则与证据，不能单独改变风险等级。</p></div>
        <div class="permission-note"><strong>该结果需要医生或药师确认</strong><p>该问题需要医生或药师确认，系统不会自动调整用药。</p><small>高风险用药时 need_human_review=true，复核入口不可隐藏。</small></div>
        ${note('缺剂量／疗程：返回补充或确认，不推断；计划保存失败／超时：保留已确认原医嘱，查询原计划后重试。')}
      </div>
    </section>
    <div class="action-row">${action('/medications/calendar', '确认后进入服药计划', '')}${action('/medications', '返回药品清单')}</div>`,
    '场景二 · 医嘱安全确认',
  ),

  '/medications/calendar': page(
    '服药日历与计划',
    '计划只来自已确认医嘱，展示日期、时段和结束状态；提醒失败可重试但不能重复通知。',
    `${subnav(medicationNav, '/medications/calendar')}
    ${steps(['录入原医嘱', '用户核对', '规则初筛', '人工复核／确认计划'], 3)}
    <div class="action-row"><span class="tag tag-simulated">示例日历 · 非真实计划</span><span class="task-status">计划状态待真实返回</span></div>
    <section class="calendar" aria-label="示例服药周日历">
      <div class="calendar-day"><strong>周一</strong><span>示例时段<br />待真实计划</span></div>
      <div class="calendar-day is-selected"><strong>周二 · 今日</strong><span>示例时段<br />打卡入口</span></div>
      <div class="calendar-day"><strong>周三</strong><span>示例时段<br />待真实计划</span></div>
      <div class="calendar-day"><strong>周四</strong><span>示例时段<br />待真实计划</span></div>
      <div class="calendar-day"><strong>周五</strong><span>示例时段<br />待真实计划</span></div>
      <div class="calendar-day"><strong>周六</strong><span>示例时段<br />待真实计划</span></div>
      <div class="calendar-day"><strong>周日</strong><span>示例时段<br />待真实计划</span></div>
    </section>
    <div class="grid grid-2"><div class="panel"><h2>提醒状态</h2><p class="error-note">示例状态：提醒失败。查询原通知后重试，不重复通知。</p></div><div class="panel"><h2>医嘱结束</h2><p>结束后计划只读，不能新增打卡；跨成员不能修改计划。</p></div></div>
    <div class="action-row">${action('/medications/checkins', '进入今日打卡', '')}${action('/medications/adherence', '查看依从性')}</div>`,
    '场景二 · 从确认医嘱到执行',
  ),

  '/medications/checkins': page(
    '今日服药打卡',
    '记录 plan_id、scheduled_at 与 taken / missed / skipped；重复事件不重复计数，漏服不自动提供补救剂量。',
    `${subnav(medicationNav, '/medications/checkins')}
    <div class="action-row"><span class="tag tag-simulated">示例打卡 · 不保存记录</span></div>
    ${table(
      ['计划字段', '示例布局', '状态选择'],
      [
        ['plan_id', '示例字段：待真实计划提供', '<span class="task-status">taken · 已服</span>'],
        ['scheduled_at', '示例时间：Asia/Shanghai 展示', '<span class="task-status">missed · 漏服</span>'],
        ['status', 'taken / missed / skipped', '<span class="task-status">skipped · 跳过</span>'],
      ],
      '服药打卡字段与状态',
    )}
    <section class="grid grid-3">
      <div class="panel"><h2>已服</h2><p>用户选择 taken 后记录；此原型不提交。</p><label class="checkbox-line"><input type="checkbox" /> 示例：已服选择</label></div>
      <div class="panel"><h2>漏服</h2><p>保留 missed 原记录，不自动建议补服剂量。</p><label class="checkbox-line"><input type="checkbox" /> 示例：漏服选择</label></div>
      <div class="panel"><h2>跳过</h2><p>保留 skipped 状态，不自动调整后续计划。</p><label class="checkbox-line"><input type="checkbox" /> 示例：跳过选择</label></div>
    </section>
    ${note('重复打卡：保留原记录，不重复计数。保存失败或超时：先查询原打卡状态，再重试。')}
    <div class="action-row">${action('/medications/adherence', '查看依从性复算布局', '')}${action('/medications/calendar', '返回服药日历')}</div>`,
    '场景二 · 执行记录',
  ),

  '/medications/adherence': page(
    '用药依从性',
    '依从性必须由原计划和打卡记录复算；无足够记录时显示空态，不给出虚构百分比。',
    `${subnav(medicationNav, '/medications/adherence')}
    <section class="grid grid-3">
      <div class="panel"><span class="eyebrow">计划记录</span><h2>示例数据</h2><p>真实统计时显示计划总数与来源。</p></div>
      <div class="panel"><span class="eyebrow">打卡记录</span><h2>示例数据</h2><p>真实统计时区分已服、漏服、跳过。</p></div>
      <div class="panel"><span class="eyebrow">依从性</span><h2>待真实记录复算</h2><p>原型不展示编造百分比。</p></div>
    </section>
    ${table(
      ['可追溯项', '布局说明', '异常处理'],
      [
        ['原计划', 'plan_id 与 scheduled_at 原记录位置', '计划缺失则不计算'],
        ['打卡', 'taken / missed / skipped 原记录位置', '重复事件不重复计数'],
        ['统计公式', '待真实需求与后端确认', '结果必须能回到原记录复算'],
      ],
      '依从性复算来源布局',
    )}
    <div class="action-row">${action('/weekly', '进入健康周报', '')}${action('/visit-package', '进入就诊资料包')}</div>
    ${stateHint}`,
    '场景二 · 可复算的依从性',
  ),

  '/metrics': page(
    '日常健康监测',
    '聚合手动与模拟来源记录，保留单位、时间、测量条件与质量状态；真实硬件接入不在 P0。',
    `${subnav(metricNav, '/metrics')}
    <section class="grid grid-3">
      <article class="panel"><span class="tag tag-simulated">模拟设备 · 合成原型</span><h2>监测录入</h2><p>数值、单位、时间、条件和症状。</p>${action('/metrics/entry', '进入监测录入')}</article>
      <article class="panel"><span class="tag">代码计算</span><h2>趋势</h2><p>无历史显示空态，缺口不插值伪造。</p>${action('/metrics/trends', '查看趋势布局')}</article>
      <article class="panel"><span class="risk-label risk-attention">建议关注，可咨询医生</span><h2>异常记录</h2><p>普通异常与急症用例分开。</p>${action('/metrics/abnormal', '查看异常与紧急分支')}</article>
    </section>
    ${table(
      ['记录', '来源', '质量', '风险'],
      [['示例测量记录 · 非真实数值', 'simulated_device · 示例标识', '单位／时间／条件待真实校验', '由后端规则返回，前端不推断']],
      '监测概览示例',
    )}
    ${stateHint}`,
    '场景三 · 日常监测',
  ),

  '/metrics/entry': page(
    '监测录入与质量校验',
    '支持手动或模拟来源布局；缺单位、时间、条件或症状信息时明确指出，不静默补值。',
    `${subnav(metricNav, '/metrics/entry')}
    ${steps(['选择来源', '录入与质量检查', '确定性规则分级', '趋势／任务／周报'], 1)}
    <section class="split-2">
      <div class="panel">
        <div class="panel-title"><h2>测量信息</h2><span class="tag tag-simulated">模拟设备 · 合成原型</span></div>
        <div class="form-grid">
          <div class="field"><label for="metric-member">成员</label><input id="metric-member" readonly value="张建国 · 合成演示数据" /></div>
          <div class="field"><label for="metric-source">source</label><select id="metric-source"><option>simulated_device · 模拟设备</option><option>manual · 手动录入</option></select></div>
          <div class="field"><label for="metric-name">metric_name</label><input id="metric-name" readonly value="示例指标：血压（仅布局）" /></div>
          <div class="field"><label for="metric-value">value</label><input id="metric-value" readonly value="示例数值 · 非真实测量" /></div>
          <div class="field"><label for="metric-unit">unit</label><input id="metric-unit" value="示例单位；缺失时须确认" /><span class="field-hint">不得自动补 mmHg 或其他单位</span></div>
          <div class="field"><label for="metric-time">measured_at</label><input id="metric-time" readonly value="示例时间 · Asia/Shanghai 展示" /></div>
          <div class="field field-full"><label for="metric-condition">测量条件</label><input id="metric-condition" readonly value="示例字段：待用户录入，不推断" /></div>
          <div class="field field-full"><label for="metric-symptom">症状信息</label><textarea id="metric-symptom" placeholder="示例数据：按已核验规则需要填写；缺失时明确提示，不会保存"></textarea></div>
        </div>
      </div>
      <div class="stack">
        <div class="panel"><h2>质量检查</h2><ul class="list-check"><li>单位、时间与来源完整</li><li>测量条件和所需症状明确</li><li>重复事件由用户核对，不重复保存</li><li>异常值与缺单位分开处理</li></ul></div>
        ${note('保存成功后才进入前置确定性规则分级；质量不合格时不提交，不由模型推断缺失信息。')}
        ${note('紧急规则先于模型，命中即中断普通路径，不等待 Agent。', 'urgent')}
      </div>
    </section>
    <div class="action-row">${action('/metrics/abnormal', '下一步：查看规则分级布局', '')}${action('/metrics/trends', '查看趋势布局')}</div>`,
    '场景三 · 数据来源与质量',
  ),

  '/metrics/trends': page(
    '监测趋势',
    '按指标、单位和时间范围展示已确认记录；单次与持续异常分开，无历史与数据缺口明确可见。',
    `${subnav(metricNav, '/metrics/trends')}
    <section class="panel">
      <div class="panel-title"><div><span class="eyebrow">示例指标 · 示例单位</span><h2>历史趋势</h2></div><span class="tag tag-simulated">示例趋势 · 非真实计算</span></div>
      <div class="chart-frame"><svg viewBox="0 0 800 300" role="img" aria-label="监测趋势线框，示例数据非真实计算"><path d="M70 30V240H760M70 65H760M70 125H760M70 185H760" fill="none" stroke="#CBD8D5" stroke-width="2"/><path d="M90 190L240 150L390 170" fill="none" stroke="#0F766E" stroke-width="5"/><path d="M540 100L720 125" fill="none" stroke="#2563EB" stroke-width="5" stroke-dasharray="12 8"/><g fill="#0F766E"><circle cx="90" cy="190" r="7"/><circle cx="240" cy="150" r="7"/><circle cx="390" cy="170" r="7"/></g><g fill="#2563EB"><rect x="533" y="93" width="14" height="14"/><rect x="713" y="118" width="14" height="14"/></g><text x="420" y="120" fill="#49615E">数据缺口（示例）</text><text x="70" y="280" fill="#49615E">时间（Asia/Shanghai 示例）</text><text x="585" y="280" fill="#49615E">数值（示例单位）</text></svg></div>
      <p>实线圆点：当前系列；虚线方点：历史对比。线形与点形同时区分，不只靠颜色。</p>
    </section>
    <section class="grid grid-3"><div class="panel"><h2>无历史</h2><p class="placeholder">暂无历史 · 不绘制虚构曲线</p></div><div class="panel"><h2>单次异常</h2><p>单次异常不等于疾病诊断，与持续异常分开。</p></div><div class="panel"><h2>部分成功</h2><p>部分时间范围不可用时标出缺失，可仅重试缺失部分。</p></div></section>
    <div class="action-row">${action('/metrics/abnormal', '查看异常记录', '')}${action('/weekly', '进入健康周报')}</div>`,
    '场景三 · 可追溯趋势',
  ),

  '/metrics/abnormal': page(
    '异常记录与规则分级',
    '普通异常与急症合成用例分开；风险由后端规则确定，紧急状态立即中断，不等待模型。',
    `${subnav(metricNav, '/metrics/abnormal')}
    ${steps(['选择来源', '录入与质量检查', '确定性规则分级', '趋势／任务／周报'], 2)}
    <section class="grid grid-2">
      <article class="panel"><div class="panel-title"><h2>普通异常 · 示例布局</h2><span class="risk-label risk-attention">建议关注，可咨询医生</span></div><p>示例数据：此处显示规则来源、测量时间、单位、症状与单次／持续异常标签。</p><p>模型不可用时仍保留原始记录和确定性规则结果，不显示假成功。</p>${action('/metrics/trends', '查看趋势')}</article>
      <article class="panel"><div class="panel-title"><h2>urgent · 示例布局</h2><span class="risk-label risk-urgent">建议尽快就医</span></div><div class="urgent-note"><p>建议尽快联系医生或前往医疗机构评估。</p></div><p>该卡片只验证固定文案，不表示当前成员存在风险。</p></article>
    </section>
    <section class="panel">
      <div class="panel-title"><div><span class="eyebrow">独立急症合成用例 · 未运行</span><h2>emergency 紧急中断验证</h2></div><span class="risk-label risk-emergency">紧急：请立即拨打 120 或前往急诊</span></div>
      <p>真实实现中由前置规则命中后直接触发；此处按钮仅打开静态紧急层。不会调用模型，不会自动拨号。</p>
      <button class="button button-danger" type="button" data-open-emergency>展示紧急中断（合成原型）</button>
    </section>
    <div class="action-row">${action('/follow-ups/tasks', '普通异常进入复查任务')}${action('/weekly', '进入健康周报')}</div>`,
    '场景三 · 安全中断优先',
  ),

  '/follow-ups': page(
    '慢病管理计划',
    '从既有管理计划开始，连接监测日历、复查任务、问卷、摘要、周报和资料包；不自动制定治疗方案。',
    `${subnav(followupNav, '/follow-ups')}
    <section class="split-2">
      <div class="panel"><div class="panel-title"><h2>既有管理计划</h2><span class="tag tag-simulated">示例计划 · 非真实医嘱</span></div><dl class="definition-grid"><div><dt>成员</dt><dd>张建国 · 合成演示数据</dd></div><div><dt>计划来源</dt><dd>示例：既有计划位置</dd></div><div><dt>监测安排</dt><dd>示例字段：待真实计划</dd></div><div><dt>复查安排</dt><dd>示例字段：待用户／计划确认</dd></div></dl></div>
      <div class="stack">${note('无既有计划时不自动创建治疗方案；提示咨询专业人员。既有档案与过敏不凭对话自动写入。')}<div class="panel"><h2>路径</h2><p>计划 → 日历 → 提醒 → 复查任务 → 随访问卷 → 随访摘要 → 周报／资料包</p></div></div>
    </section>
    <div class="action-row">${action('/follow-ups/calendar', '进入监测日历', '')}${action('/follow-ups/tasks', '查看复查任务')}</div>
    ${stateHint}`,
    '场景四 · 慢病随访',
  ),

  '/follow-ups/calendar': page(
    '监测与复查日历',
    '日历同时展示监测与复查安排、提醒状态和来源；提醒失败可重试，但不得重复通知。',
    `${subnav(followupNav, '/follow-ups/calendar')}
    <section class="calendar" aria-label="示例随访周日历">
      <div class="calendar-day"><strong>周一</strong><span>示例监测<br />来源待真实记录</span></div>
      <div class="calendar-day"><strong>周二</strong><span>示例监测<br />来源待真实记录</span></div>
      <div class="calendar-day is-selected"><strong>周三 · 复查</strong><span>示例复查任务<br />用户确认位置</span></div>
      <div class="calendar-day"><strong>周四</strong><span>示例监测<br />来源待真实记录</span></div>
      <div class="calendar-day"><strong>周五</strong><span>示例提醒<br />状态待真实返回</span></div>
      <div class="calendar-day"><strong>周六</strong><span>无示例任务</span></div>
      <div class="calendar-day"><strong>周日</strong><span>无示例任务</span></div>
    </section>
    <section class="grid grid-2"><div class="panel"><h2>提醒失败</h2><p class="error-note">示例状态：提醒失败。查询原通知后重试，不重复通知。</p></div><div class="panel"><h2>权限撤销</h2><p>停止通知并清理对应成员缓存；不得继续读取日历或发送提醒。</p>${action('/403', '验证撤销后无权限')}</div></section>
    <div class="action-row">${action('/follow-ups/tasks', '进入复查任务', '')}${action('/', '返回首页核对任务')}</div>`,
    '场景四 · 计划、日历与提醒',
  ),

  '/follow-ups/tasks': page(
    '复查任务',
    '用户确认后才创建任务；任务来源、计划日期和状态可追踪，首页与日历一致可见。',
    `${subnav(followupNav, '/follow-ups/tasks')}
    ${steps(['选择来源', '用户确认事项与日期', '创建任务', '首页／日历一致可见'], 1)}
    ${table(
      ['任务', '来源', '计划日期', '状态'],
      [
        ['父亲复查事项 · 示例任务', '报告解读的用户确认动作 · 示例关联', '示例日期 · 待既有计划或用户确认', '<span class="task-status">待真实任务状态</span>'],
        ['日常监测跟进 · 示例任务', '监测规则与既有计划 · 示例关联', '示例日期 · 待确认', '<span class="task-status">不自动调整医嘱</span>'],
      ],
      '复查任务示例布局',
    )}
    <section class="split-2"><div class="panel"><h2>用户确认</h2><p>示例数据：复查事项、来源、日期和责任角色。</p><label class="checkbox-line"><input type="checkbox" /> 确认任务内容与日期（原型控件）</label></div><div class="panel"><h2>失败与重复保护</h2><p>失败／超时不显示完成；先查询原任务再重试，不重复创建。确认成功后才显示 completed。</p></div></section>
    <div class="action-row">${action('/follow-ups/questionnaire', '进入随访问卷', '')}${action('/follow-ups/calendar', '返回监测日历')}${action('/', '回首页核对')}</div>`,
    '场景四 · 用户确认的复查任务',
  ),

  '/follow-ups/questionnaire': page(
    '随访问卷',
    '根据既有计划展示问题和原始回答；数据不完整时标出缺失，不自动补答或写入长期病史。',
    `${subnav(followupNav, '/follow-ups/questionnaire')}
    <section class="split-2">
      <div class="panel">
        <h2>问卷问题 · 示例数据</h2>
        <div class="form-grid">
          <div class="field field-full"><label for="followup-q1">示例问题：本期监测记录是否完整？</label><select id="followup-q1"><option>示例：待回答</option><option>示例：已提供原记录</option><option>示例：部分缺失</option></select></div>
          <div class="field field-full"><label for="followup-q2">示例问题：需要向医生咨询的事项</label><textarea id="followup-q2" placeholder="示例数据：用户填写；不会保存"></textarea></div>
          <div class="field field-full"><label for="followup-q3">示例问题：原医嘱执行情况</label><input id="followup-q3" readonly value="从真实打卡记录读取，不自动补答" /></div>
        </div>
      </div>
      <div class="stack"><div class="panel"><h2>数据完整性</h2><p class="permission-note">示例状态：部分回答缺失。明确列出未完成项，不推断答案。</p></div><div class="panel"><h2>保存与恢复</h2><p>加载、错误、超时和部分成功均显示真实状态；草稿保存属于设计需求，待契约补充。</p></div></div>
    </section>
    <div class="action-row">${action('/follow-ups/summary', '进入随访摘要', '')}${action('/follow-ups/tasks', '返回复查任务')}</div>`,
    '场景四 · 随访问答',
  ),

  '/follow-ups/summary': page(
    '随访摘要',
    '摘要逐项引用原问卷、监测、用药和复查记录；不确定项与人工复核不可隐藏。',
    `${subnav(followupNav, '/follow-ups/summary')}
    <div class="action-row"><span class="tag tag-simulated">示例字段布局 · 非 Agent 输出</span><span class="task-status">completed 仅在真实成功后使用</span></div>
    <section class="grid grid-2">
      <div class="panel"><h2>摘要与未完成项</h2><p class="placeholder">summary 字段位置：待真实结构化结果</p><ul class="list-check"><li>示例：问卷缺失项位置</li><li>示例：监测数据缺口位置</li><li>示例：待咨询医生问题位置</li></ul><p>uncertainties[]：待真实返回，不编造确定结论。</p></div>
      <div class="panel"><h2>原记录引用</h2><ol class="timeline"><li><strong>随访问卷</strong><span>示例来源链接位置</span></li><li><strong>监测与用药记录</strong><span>示例来源链接位置</span></li><li><strong>复查任务</strong><span>示例来源链接位置</span></li></ol><div class="permission-note"><strong>该结果需要医生或药师确认</strong><p>need_human_review=true 时不可隐藏。</p></div></div>
    </section>
    ${note('模型／知识无可靠结果：暂时无法生成可靠结果，请稍后重试或咨询医生/药师。Agent disabled：Agent 服务不可用。')}
    <div class="action-row">${action('/weekly', '进入健康周报', '')}${action('/visit-package', '进入就诊资料包')}</div>`,
    '场景四 · 摘要与人工复核',
  ),

  '/weekly': page(
    '家庭健康周报',
    '按日期范围汇总报告、用药、监测和随访；逐项指向原记录，来源缺失时明确部分成功。',
    `<div class="action-row"><span class="tag tag-simulated">合成原型 · 周报未生成</span><span class="tag">日期范围：示例字段</span></div>
    <section class="panel"><div class="form-grid"><div class="field"><label for="weekly-start">开始日期</label><input id="weekly-start" readonly value="示例日期 · Asia/Shanghai" /></div><div class="field"><label for="weekly-end">结束日期</label><input id="weekly-end" readonly value="示例日期 · Asia/Shanghai" /></div></div></section>
    ${table(
      ['来源模块', '预览内容', '完整性'],
      [
        ['报告', '示例：已确认报告与解读来源位置', '待真实记录；无依据不生成结论'],
        ['用药', '示例：计划、打卡与依从性来源位置', '重复打卡不重复计数'],
        ['监测', '示例：数值、单位、时间与风险来源位置', '模拟来源标识保留'],
        ['随访', '示例：任务、问卷、摘要与待咨询问题位置', '缺失项明确列出'],
      ],
      '健康周报来源布局',
    )}
    <section class="grid grid-2"><div class="panel"><h2>部分成功</h2><p>示例状态：部分来源不可用。展示可用部分并标出缺失，仅重试缺失部分。</p></div><div class="panel"><h2>空与无权限</h2><p>无数据不编造周报；授权撤销后清理预览并拒绝导出。</p>${action('/403', '验证周报权限撤销')}</div></section>
    <div class="action-row">${action('/visit-package', '整理就诊资料包', '')}${action('/profile', '回到成员档案')}</div>`,
    '连续管理输出 · 健康周报',
  ),

  '/visit-package': page(
    '就诊资料包',
    '整理近期报告、用药、监测、过敏与待咨询问题；预览逐项可核对，下载前重新鉴权。',
    `<div class="action-row"><span class="tag tag-simulated">合成原型 · 资料包未生成</span><span class="tag">导出权限：下载时重新验证</span></div>
    <section class="split-2">
      <div class="panel"><h2>资料目录</h2><ol class="timeline"><li><strong>报告与医学依据</strong><span>示例来源位置 · 不含未确认 OCR 字段</span></li><li><strong>药品、医嘱与打卡</strong><span>示例来源位置 · 原医嘱可追溯</span></li><li><strong>监测与异常</strong><span>示例来源位置 · 保留单位、时间和来源</span></li><li><strong>过敏与既有档案</strong><span>示例来源位置 · 不凭对话写入</span></li><li><strong>待咨询问题</strong><span>示例来源位置 · 用户确认</span></li></ol></div>
      <div class="stack"><div class="panel"><h2>缺失项</h2><p class="placeholder">示例数据：列出缺失来源和未完成内容</p><p>资料包内容不完整时明确显示，不自动补齐。</p></div><div class="permission-note"><strong>下载权限撤销</strong><p>重新鉴权失败即拒绝读取、导出与通知，清理缓存并进入 403；不包含未授权成员资料。</p></div></div>
    </section>
    <div class="action-row">${action('/403', '演示下载权限撤销', 'button-danger')}${action('/weekly', '返回健康周报')}${action('/tech-view', '查看脱敏技术视图')}</div>`,
    '连续管理输出 · 就诊准备',
  ),

  '/agent': page(
    'Agent 任务入口',
    '仅在后端鉴权、数据检查和前置安全规则通过后选择三条既定工作流；前端不伪造任务或输出。',
    `${steps(['鉴权与数据检查', '前置安全规则', '选择工作流', '任务状态与结构化结果'], 2)}
    <section class="grid grid-3">
      <article class="panel"><span class="eyebrow">workflow</span><h2>report_to_followup</h2><p>报告到复查：仅使用已确认报告和依据。</p>${action('/reports/confirm', '先查看报告确认')}</article>
      <article class="panel"><span class="eyebrow">workflow</span><h2>instruction_to_medication</h2><p>医嘱到服药：仅使用已确认医嘱。</p>${action('/medications/instructions', '先查看医嘱确认')}</article>
      <article class="panel"><span class="eyebrow">workflow</span><h2>metric_to_visit_prep</h2><p>监测异常到就诊准备：紧急规则先行。</p>${action('/metrics/abnormal', '先查看监测分级')}</article>
    </section>
    <section class="panel"><h2>五种任务状态</h2><div class="action-row"><span class="task-status">uploaded</span><span class="task-status">processing</span><span class="task-status">need_confirmation</span><span class="task-status">completed</span><span class="task-status">failed</span></div><p>以上仅展示标签。真实重试先查询原 task_id，不重复创建；只有真实成功才显示 completed。</p></section>
    ${note('Agent 服务不可用时明确显示“Agent 服务不可用”，确定性上传确认、规则与任务仍可按真实能力使用，但不能宣称 AgentArts 演示成功。')}
    <div class="action-row">${action('/agent/result', '查看结构化结果布局', '')}${action('/states', '查看失败与降级状态')}</div>`,
    '总控与专科 Agent · 设计入口',
  ),

  '/agent/result': page(
    'Agent 任务结果',
    '结构化结果字段的布局示例；所有值待真实 schema 和任务返回，不拆长文本猜字段，不伪造 Agent 输出。',
    `<div class="action-row"><span class="tag tag-simulated">合成原型 · 非 Agent 输出</span><span class="task-status">task_id：待真实返回</span></div>
    <section class="grid grid-2">
      <div class="panel"><h2>summary</h2><p class="placeholder">示例字段位置 · 待真实摘要</p><h2>findings[]</h2><p class="placeholder">示例字段位置 · 待真实发现列表</p><h2>actions[]</h2><p class="placeholder">示例字段位置 · 待真实行动列表</p></div>
      <div class="panel"><h2>evidence[]</h2>${table(['字段', '值'], [['source_id', '待真实来源'], ['title', '待真实标题'], ['section', '待真实章节'], ['excerpt', '待真实摘录'], ['url', '待真实链接']], 'Agent 依据字段布局')}</div>
    </section>
    <section class="grid grid-3"><div class="panel"><h2>risk_level</h2><p>info / attention / urgent / emergency</p><small>原样展示后端规则等级，模型不得覆盖。</small></div><div class="panel"><h2>uncertainties[]</h2><p class="placeholder">待真实不确定项</p></div><div class="panel"><h2>trace_id</h2><p class="placeholder">示例字段位置 · 非真实 ID</p></div></section>
    <div class="permission-note"><strong>该结果需要医生或药师确认</strong><p>need_human_review=true 时不可隐藏。</p></div>
    ${note('模型／知识无可靠结果：暂时无法生成可靠结果，请稍后重试或咨询医生/药师。无依据不生成结论。')}
    <div class="action-row">${action('/tech-view', '查看脱敏 Trace 布局', '')}${action('/agent', '返回任务入口')}</div>`,
    'Agent 结构化结果 · 设计布局',
  ),

  '/tech-view': page(
    '多智能体技术视图',
    '只展示真实脱敏白名单事件；不展示原始思维链、报告全文、凭证或其他成员信息。',
    `<div class="action-row"><span class="tag tag-simulated">合成原型 · 无真实调用记录</span><span class="tag">request_id：示例字段，非真实 ID</span><span class="tag">trace_id：示例字段，非真实 ID</span></div>
    ${table(
      ['阶段', '事件布局', '状态', '耗时'],
      [
        ['工作流', '示例：脱敏 workflow 事件位置', '待真实事件', '待真实事件计算'],
        ['专科 Agent', '示例：名称与脱敏状态位置', '待真实事件', '待真实事件计算'],
        ['工具', '示例：工具名、脱敏输入输出摘要位置', '待真实事件', '待真实事件计算'],
        ['知识来源', '示例：source_id/title/section/url 位置', '待真实事件', '不适用／待真实定义'],
      ],
      '技术视图脱敏事件布局',
    )}
    <section class="split-2"><div class="panel"><h2>脱敏事件时间线</h2><ol class="timeline"><li><strong>事件占位</strong><span>不填写虚构时间、平台路径或调用结果</span></li><li><strong>失败状态占位</strong><span>部分事件不可用时明确部分成功，不虚构缺失耗时</span></li></ol></div><div class="panel"><h2>禁止展示</h2><ul class="list-check"><li>原始思维链</li><li>完整报告原文</li><li>身份证号、手机号等敏感明文</li><li>密钥、凭证与其他成员数据</li></ul></div></section>
    ${note('Agent disabled：Agent 服务不可用。失败与超时应保留真实失败状态，不能通过技术视图包装为成功。')}
    <div class="action-row">${action('/agent/result', '返回 Agent 结果')}${action('/error', '查看失败页')}</div>`,
    '可观测性 · 脱敏白名单',
  ),

  '/states': page(
    '六类状态、五种任务状态与固定风险文案',
    '集中验证通用组件布局；业务页仍须按 IA 第 6 节分别接入真实状态，不能用本页替代业务闭环。',
    `<section class="state-grid">
      <article class="panel"><h2>加载</h2><div class="state-sample"><div class="loading-line"></div><div class="loading-line"></div><div class="loading-line short"></div><p>加载当前成员数据；不显示旧成员内容。</p></div></article>
      <article class="panel"><h2>空</h2><div class="state-sample"><h3>暂无数据</h3><p>说明缺口与合法下一步，不编造结果。</p>${action('/reports/upload', '示例恢复：上传报告')}</div></article>
      <article class="panel"><h2>接口错误</h2><div class="state-sample"><p class="error-note">显示错误与 request_id；保留已确认内容。</p>${action('/error', '查看错误恢复布局')}</div></article>
      <article class="panel"><h2>无权限</h2><div class="state-sample"><p>清理受限内容和缓存，不显示其他成员数据。</p>${action('/403', '进入无权限页')}</div></article>
      <article class="panel"><h2>超时</h2><div class="state-sample"><p class="error-note">任务状态未知，不显示成功。</p><p>查询原任务后重试，不重复创建。</p>${action('/error', '查看超时布局')}</div></article>
      <article class="panel"><h2>部分成功</h2><div class="state-sample"><p class="permission-note">部分内容暂不可用；明确可用与缺失部分。</p>${action('/weekly', '查看周报部分成功布局')}</div></article>
    </section>
    <section class="panel"><h2>异步任务状态</h2><div class="action-row"><span class="task-status">uploaded</span><span class="task-status">processing</span><span class="task-status">need_confirmation</span><span class="task-status">completed</span><span class="task-status">failed</span></div><p>确认成功才显示 completed；重试不能重复创建任务。</p></section>
    <section class="panel"><h2>四级风险原文</h2><div class="stack"><div><span class="risk-label risk-info">一般信息</span><p>info · 仅固定标签</p></div><div><span class="risk-label risk-attention">建议关注，可咨询医生</span><p>attention · 仅固定标签</p></div><div><span class="risk-label risk-urgent">建议尽快就医</span><p>建议尽快联系医生或前往医疗机构评估。</p></div><div><span class="risk-label risk-emergency">紧急：请立即拨打 120 或前往急诊</span><p>检测到可能的紧急信号，请立即拨打 120 或前往急诊。</p></div></div></section>
    <section class="grid grid-2"><div class="permission-note"><strong>该结果需要医生或药师确认</strong><p>该问题需要医生或药师确认，系统不会自动调整用药。</p></div><div class="info-note"><p>暂时无法生成可靠结果，请稍后重试或咨询医生/药师。</p><p><strong>Agent 服务不可用</strong></p></div></section>
    <div class="action-row"><button class="button button-danger" type="button" data-open-emergency>验证紧急中断层</button>${action('/', '返回家庭首页')}</div>`,
    '通用状态与安全验收',
  ),

  '/403': page(
    '暂无访问权限',
    '当前身份没有此成员或数据范围的授权，或授权已撤销。受限页面内容和缓存必须立即清理。',
    `<section class="panel"><p class="permission-note">无权限 / 403 · 原型状态</p><h2>不能读取、修改或导出此内容</h2><p>本人管理自己的数据；照护者只访问明确授权范围；演示管理员不能绕过授权。</p><ul class="list-check"><li>不显示上一成员缓存或文件元数据</li><li>授权撤销后停止读取、通知和下载</li><li>重新鉴权仍失败时保持拒绝，不提供绕过入口</li></ul><div class="action-row">${action('/family/roles', '查看授权范围', '')}${action('/', '返回家庭首页')}</div></section>`,
    '权限边界 · 403',
  ),

  '/404': page(
    '页面不存在',
    '当前地址没有对应页面。未知 Hash 也会进入此视图，不将路由错误伪装成业务失败。',
    `<section class="panel"><p class="error-note">404 · 页面未找到</p><h2>检查地址或返回可访问页面</h2><p>此页面不携带健康数据，不影响已有真实记录。</p><div class="action-row">${action('/', '返回家庭首页', '')}${action('/states', '查看状态验收')}</div></section>`,
    '全局路由 · 404',
  ),

  '/error': page(
    '暂时无法完成请求',
    '统一展示接口错误、失败与超时；保留可确认内容，真实状态未知时不写成成功。',
    `<section class="grid grid-2"><div class="panel"><span class="tag tag-error">接口错误 · 示例状态</span><h2>请求未完成</h2><p>request_id：示例字段，不是真实请求 ID。</p><p>显示后端错误消息与 details 的安全视图，不暴露敏感信息。</p>${action('/states', '返回状态验收')}</div><div class="panel"><span class="tag tag-error">超时 · 示例状态</span><h2>任务状态未知</h2><p>先查询原报告、任务、打卡或通知状态，再重试；不得重复创建。</p><p>暂时无法生成可靠结果，请稍后重试或咨询医生/药师。</p>${action('/agent', '查看任务状态布局')}</div></section>
    ${note('Agent disabled 时明确显示“Agent 服务不可用”。模型失败不改变已确定的风险等级，不包装为成功。')}`,
    '全局异常与恢复',
  ),
}
