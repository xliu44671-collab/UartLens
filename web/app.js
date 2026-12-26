const $ = (id) => document.getElementById(id)
const wave = $('wave'),
  g = wave.getContext('2d'),
  pageSize = 100
let csv,
  report,
  index = 0,
  period,
  start,
  range,
  origin,
  pixel,
  uploaded,
  uploadName,
  page = 0,
  visible = [],
  drag = null
const clamp = (x, a, b) => Math.max(a, Math.min(b, x))
const hex = (f) =>
  f.errors.includes('short') ? '—' : '0x' + f.value.toString(16).toUpperCase().padStart(2, '0')
const chr = (n) =>
  ({ 9: 'TAB', 10: 'LF', 13: 'CR', 32: 'SP' })[n] || (n >= 33 && n < 127 ? String.fromCharCode(n) : '·')
const titles = { short: '采集截断', stop: '停止位错误', parity: '校验错误' }
const status = (f) => f.errors.map((e) => titles[e]).join(' / ') || '正常'
const forced = () => +($('baud').value === '-1' ? $('manual').value : $('baud').value)
const args = () => [csv, +$('unit').value, forced(), $('mode').value]
const simple = (t) => Number(t.toFixed(3)).toString()
function download(text, name) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }))
  link.download = name
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(link.href), 6000)
}
function choose() {
  const k = +$('demo').value
  csv = k === 3 ? uploaded : sample(k)
  $('fileName').textContent = k === 3 ? uploadName : 'demo_0' + (k + 1) + '.csv'
  $('baud').value = '0'
  $('mode').value = k === 1 ? '8E1' : '8N1'
  const header = csv.split('\n', 1)[0].toLowerCase()
  $('unit').value = /\bns\b|_ns/.test(header)
    ? '0.001'
    : /\bms\b|_ms/.test(header)
      ? '1000'
      : /\bs\b|_s\b|seconds/.test(header) && !/microseconds/.test(header)
        ? '1000000'
        : '1'
  refresh()
}
function warning(msg) {
  $('warning').hidden = !msg
  $('warning').textContent = msg
}
function refresh() {
  $('manual').hidden = $('baud').value !== '-1'
  let result
  try {
    result =
      !$('manual').hidden && (!$('manual').validity.valid || !forced())
        ? '请输入 50 到 4000000 之间的整数波特率。'
        : JSON.parse(analyze(...args()))
  } catch {
    result = '无法读取，请核对数据格式。'
  }
  const failed = typeof result === 'string'
  $('result').hidden = $('metrics').hidden = $('save').disabled = failed
  if (failed) {
    report = null
    warning(result)
    return
  }
  report = result
  period = 1e6 / report.rate
  $('rate').textContent = report.rate.toLocaleString('en-US')
  $('width').textContent = simple(period)
  $('total').textContent = report.frames.length
  $('faults').textContent = report.faults
  $('faults').className = report.faults ? 'orange' : 'green'
  $('span').textContent = ' / ' + simple(report.trace.duration) + ' μs'
  const notes = []
  if (report.uncertain)
    notes.push(
      '自动估算不确定，请核对单位或手动指定波特率。候选值为 ' +
        report.fits
          .slice(0, 3)
          .map((v) => v.rate)
          .join('、') +
        '。',
    )
  if (report.ignored) notes.push('忽略了 ' + report.ignored + ' 个未通过起始位采样的短脉冲。')
  if (report.trace.levels[0] === 0) notes.push('采集开始时电平为低，首个下降沿之前的数据已跳过。')
  const t = report.timing
  $('timing').textContent =
    (t.count
      ? '共 ' +
        t.count +
        ' 个帧内跳变，平均绝对偏差 ' +
        t.mean_abs_pct.toFixed(2) +
        '%，最大偏差 ' +
        t.worst_pct.toFixed(2) +
        '%（第 ' +
        t.frame +
        ' 帧，' +
        simple(t.edge_us) +
        ' μs）。'
      : '缺少可测的帧内跳变。') +
    (t.after_frame ? '最长帧间空隙为 ' + simple(t.gap_us) + ' μs，位于第 ' + t.after_frame + ' 帧之后。' : '')
  $('fits').replaceChildren()
  for (const fit of report.fits.slice(0, 3)) {
    const btn = document.createElement('button')
    btn.textContent = fit.rate + ' Bd · ' + fit.score.toFixed(1) + ' 分'
    btn.onclick = () => {
      $('baud').value = '-1'
      $('manual').value = fit.rate
      refresh()
    }
    $('fits').append(btn)
  }
  warning(notes.join(' '))
  index = Math.max(
    0,
    report.frames.findIndex((f) => f.errors.length),
  )
  $('only').checked = false
  start = 0
  range = Math.min(report.trace.duration, period * (innerWidth < 620 ? 25 : 60))
  filter()
  select(index, true)
}
function filter() {
  visible = report.frames.map((f, i) => i).filter((i) => !$('only').checked || report.frames[i].errors.length)
  page = 0
  renderList()
}
function renderList() {
  $('rows').replaceChildren()
  for (const i of visible.slice(page * pageSize, (page + 1) * pageSize)) {
    const f = report.frames[i],
      tr = document.createElement('tr')
    const label = document.createElement('button')
    label.textContent = String(i + 1).padStart(2, '0')
    tr.insertCell().append(label)
    tr.dataset.i = i
    tr.onclick = () => select(i, true)
    for (const v of [simple(f.start), hex(f), f.errors.includes('short') ? '—' : chr(f.value), status(f)])
      tr.insertCell().textContent = v
    tr.lastChild.className = 'status ' + (f.errors.length ? 'orange' : 'green')
    tr.classList.toggle('selected', i === index)
    $('rows').append(tr)
  }
  $('empty').hidden = !!visible.length
  $('back').disabled = !page
  $('next').disabled = (page + 1) * pageSize >= visible.length
  $('page').textContent =
    '共 ' + visible.length + ' 帧　' + (page + 1) + ' / ' + Math.max(1, Math.ceil(visible.length / pageSize))
  $('list').scrollTop = 0
}
function frameWidth() {
  return 1 + Number(report.mode[0]) + Number(report.mode[1] !== 'N') + Number(report.mode[2])
}
function select(i, move) {
  if (!report) return
  index = clamp(i, 0, report.frames.length - 1)
  const f = report.frames[index],
    ptr = visible.indexOf(index)
  if (ptr >= 0 && Math.floor(ptr / pageSize) !== page) {
    page = Math.floor(ptr / pageSize)
    renderList()
  }
  for (const tr of $('rows').children) {
    const yes = +tr.dataset.i === index
    tr.classList.toggle('selected', yes)
    if (yes) {
      const box = tr.getBoundingClientRect(),
        list = $('list').getBoundingClientRect()
      if (box.bottom > list.bottom || box.top < list.top + 40)
        $('list').scrollTop += box.top - list.top - list.height / 2
    }
  }
  $('frame').textContent = '帧 ' + String(index + 1).padStart(2, '0') + ' · 位解析'
  $('byte').textContent = hex(f) + (f.errors.includes('short') ? '' : '  /  ' + chr(f.value))
  $('when').textContent = simple(f.start) + ' μs'
  $('bits').replaceChildren()
  const d = Number(report.mode[0])
  for (let k = 0; k < frameWidth(); k++) {
    const tag = k === 0 ? 'S' : k <= d ? 'D' + (k - 1) : k === d + 1 && report.mode[1] !== 'N' ? 'P' : 'T'
    const el = document.createElement('div'),
      value = document.createElement('strong')
    el.textContent = tag
    value.textContent = f.bits[k] ?? '–'
    value.className =
      f.bits[k] == null || (tag === 'T' && !f.bits[k]) || (tag === 'P' && f.errors.includes('parity'))
        ? 'bad'
        : tag.startsWith('D')
          ? 'data'
          : ''
    el.append(value)
    $('bits').append(el)
  }
  $('reason').textContent = f.errors.length
    ? f.errors
        .map(
          (e) =>
            ({
              short: '采集在帧内结束，无法确认完整字节。',
              stop: '停止位采到低电平，请核对波特率和帧格式。',
              parity: '收到的校验位与数据计算结果不符，请先核对奇偶校验设置。',
            })[e],
        )
        .join(' ')
    : '起始位、停止位' + (report.mode[1] === 'N' ? '' : '和校验位') + '均符合 ' + report.mode + ' 格式。'
  $('reason').className = 'msg' + (f.errors.length ? ' warn' : '')
  $('prevF').disabled = ptr <= 0
  $('nextF').disabled = ptr < 0 || ptr === visible.length - 1
  const offset = Math.max(0, index - 32)
  $('decoded').textContent =
    (offset ? '…' : '') +
    report.frames
      .slice(offset, offset + 96)
      .map((q) =>
        q.errors.length
          ? '�'
          : q.value === 32
            ? ' '
            : q.value === 13
              ? '␍'
              : q.value === 10
                ? '␊'
                : q.value === 9
                  ? '⇥'
                  : chr(q.value),
      )
      .join('') +
    (offset + 96 < report.frames.length ? '…' : '')
  if (move && (f.start < start || f.start + frameWidth() * period > start + range))
    start = f.start - (range - period * frameWidth()) / 2
  draw()
}
function draw() {
  if (!report) return
  const w = wave.clientWidth,
    h = wave.clientHeight,
    dpr = devicePixelRatio || 1
  wave.width = w * dpr
  wave.height = h * dpr
  g.scale(dpr, dpr)
  const { trace, frames } = report,
    max = Math.max(0, trace.duration - range)
  start = clamp(start, 0, max)
  $('position').disabled = max === 0
  $('position').value = max ? (start / max) * 10000 : 0
  $('scale').textContent = simple(start) + ' – ' + simple(start + range) + ' μs'
  $('cursor').textContent = 'RX  /  ' + report.mode + '  /  ' + report.rate + ' Bd'
  origin = 34
  pixel = (w - origin - 14) / range
  const x = (t) => origin + (t - start) * pixel,
    top = 65,
    bottom = h - 54
  const line = (x1, y1, x2, y2, c) => {
    g.beginPath()
    g.strokeStyle = c
    g.moveTo(x1, y1)
    g.lineTo(x2, y2)
    g.stroke()
  }
  const label = (s, x, y, c, align = 'center') => {
    g.fillStyle = c
    g.textAlign = align
    g.fillText(s, x, y)
  }
  g.font = '12px monospace'
  const step = range / ((w - 50) / 85),
    unit = 10 ** Math.floor(Math.log10(step))
  const gap = ([1, 2, 5, 10].find((n) => n * unit >= step) || 10) * unit
  for (let i = Math.ceil(start / gap); i <= Math.floor((start + range) / gap); i++) {
    const a = x(i * gap)
    line(a, 0, a, h - 26, '#26384c')
    if (a < w - 26) label(simple(i * gap), a, h - 9, '#95aabe')
  }
  for (let i = 0; i < 5; i++)
    line(origin, top + (i * (bottom - top)) / 4, w - 14, top + (i * (bottom - top)) / 4, '#26384c')
  label('1', 15, top + 4, '#abbfd1')
  label('0', 15, bottom + 4, '#abbfd1')
  g.save()
  g.beginPath()
  g.rect(origin, 0, w - origin - 14, h)
  g.clip()
  const cols = frameWidth()
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i],
      a = x(f.start),
      b = x(Math.min(f.start + period * cols, trace.duration))
    if (b < origin || a > w) continue
    const active = i === index,
      bad = f.errors.length,
      c = bad ? '#ffae78' : active ? '#67e2c3' : '#c1d5e9'
    if (active) {
      g.fillStyle = bad ? '#fd8a471c' : '#43d6aa18'
      g.fillRect(a, 0, b - a, h - 26)
    }
    g.fillStyle = bad ? '#613929' : active ? '#15564f' : '#223b51'
    g.fillRect(a + 1, 5, Math.max(1, b - a - 2), 26)
    if (b - a > 36)
      label(
        hex(f) + (b - a > 90 ? '  ' + (f.errors.includes('short') ? '' : chr(f.value)) : ''),
        (a + b) / 2,
        22,
        c,
      )
    if (active) {
      for (let j = 0; j < cols; j++) {
        const mid = x(f.start + period * (j + 0.5))
        if (pixel * period > 7) line(mid, 38, mid, h - 32, '#86c5c333')
        if (f.bits[j] != null && pixel * period > 6) {
          g.fillStyle = c
          g.beginPath()
          g.arc(mid, f.bits[j] ? top : bottom, 3, 0, Math.PI * 2)
          g.fill()
          if (pixel * period > 12) label(f.bits[j], mid, h - 32, c)
        }
      }
    }
  }
  let k = 0
  while (k + 1 < trace.times.length && trace.times[k + 1] <= start) k++
  let level = trace.levels[k] ? top : bottom
  g.beginPath()
  g.moveTo(origin, level)
  for (k++; k < trace.times.length && trace.times[k] <= start + range; k++) {
    const at = x(trace.times[k])
    g.lineTo(at, level)
    level = trace.levels[k] ? top : bottom
    g.lineTo(at, level)
  }
  g.lineTo(w - 14, level)
  g.strokeStyle = '#65e9c1'
  g.lineWidth = 2
  g.lineJoin = 'round'
  g.stroke()
  g.restore()
}
function zoom(size) {
  const t = report.frames[index].start + (frameWidth() * period) / 2
  range = Math.min(report.trace.duration, Math.max(3 * period, size))
  start = t - range / 2
  draw()
}
wave.onpointerdown = (e) => {
  drag = { x: e.clientX, t: start }
  wave.setPointerCapture(e.pointerId)
}
wave.onpointermove = (e) => {
  if (!report) return
  if (drag && Math.abs(e.clientX - drag.x) > 3) {
    start = drag.t - (e.clientX - drag.x) / pixel
    draw()
  }
  const us = clamp(
    start + (e.clientX - wave.getBoundingClientRect().left - origin) / pixel,
    0,
    report.trace.duration,
  )
  $('cursor').textContent = 't = ' + simple(us) + ' μs'
}
wave.onpointerup = (e) => {
  if (drag && Math.abs(e.clientX - drag.x) <= 3) {
    const us = start + (e.clientX - wave.getBoundingClientRect().left - origin) / pixel
    let n = 0
    while (n + 1 < report.frames.length && report.frames[n + 1].start <= us) n++
    if ($('only').checked && !report.frames[n].errors.length) {
      $('only').checked = false
      filter()
    }
    select(n, false)
  }
  drag = null
}
wave.onpointercancel = () => {
  drag = null
}
$('position').oninput = () => {
  start = (+$('position').value * (report.trace.duration - range)) / 10000
  draw()
}
$('only').onchange = () => {
  filter()
  select(visible.includes(index) ? index : (visible[0] ?? index), true)
}
$('prevF').onclick = () => select(visible[visible.indexOf(index) - 1], true)
$('nextF').onclick = () => select(visible[visible.indexOf(index) + 1], true)
$('back').onclick = () => {
  page--
  renderList()
}
$('next').onclick = () => {
  page++
  renderList()
}
$('all').onclick = () => zoom(report.trace.duration)
$('focus').onclick = () => zoom(period * (frameWidth() + 2))
$('minus').onclick = () => zoom(range * 2)
$('plus').onclick = () => zoom(range / 2)
$('demo').onchange = choose
for (const key of ['mode', 'baud', 'unit', 'manual']) $(key).onchange = refresh
$('help').onclick = () => $('guide').showModal()
$('close').onclick = () => $('guide').close()
$('example').onclick = () => download(csv, 'uart-input.csv')
$('save').onclick = () => download(export_csv(...args()), 'uart-report.csv')
$('open').onclick = () => $('pick').click()
$('pick').onchange = async (e) => {
  const file = e.target.files[0]
  if (!file) return
  e.target.value = ''
  if (file.size > 4 * 1024 ** 2) {
    warning('新文件超过 4 MiB，仍显示上一次结果。')
    return
  }
  try {
    uploaded = (await file.text()).replace(/^\uFEFF/, '')
  } catch {
    warning('文件读取失败，仍显示上一次结果。')
    return
  }
  uploadName = file.name
  $('custom').hidden = false
  $('custom').textContent = file.name
  $('demo').value = '3'
  choose()
}
window.addEventListener('resize', draw)
choose()
