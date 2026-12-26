///|
/// The first row establishes t=0. The final sample bounds observable time.
#derive(ToJson)
struct Trace {
  times : Array[Double]
  levels : Array[Int32]
  duration : Double
}

///|
#derive(ToJson)
struct Frame {
  start : Double
  value : Int32
  bits : Array[Int32]
  errors : Array[String]
}

///|
#derive(ToJson)
struct Fit {
  rate : Int32
  score : Double
}

///|
#derive(ToJson)
struct Report {
  timing : Timing
  trace : Trace
  frames : Array[Frame]
  rate : Int32
  uncertain : Bool
  fits : Array[Fit]
  faults : Int32
  ignored : Int32
  mode : String
}

///|
fn parse_trace(csv : String, scale : Double) -> Result[Trace, String] {
  let times = []
  let levels = []
  let mut origin = 0.0
  let mut last = -1.0
  let mut line = 0
  let mut header = false
  for raw in csv.split("\n") {
    line += 1
    let row = raw.trim()
    if row.is_empty() || row.has_prefix("#") {
      continue
    }
    if line > 200002 {
      return Err("最多读取 20 万行。请先截取一段波形。")
    }
    let cols = row.split(",").take(3).to_array()
    if cols.length() != 2 {
      return Err("第 \{line} 行需要两列，用英文逗号分隔。")
    }
    let stamp = cols[0].trim()
    if times.is_empty() &&
      !header &&
      (stamp.to_lower().has_prefix("time") || stamp.has_prefix("时间")) {
      header = true
      continue
    }
    let t = @string.parse_double(stamp) catch {
      _ => return Err("第 \{line} 行的时间无效。")
    }
    if !t.is_finite() {
      return Err("第 \{line} 行的时间必须为有限数值。")
    }
    let bit = match cols[1].trim() {
      "1" => 1
      "0" => 0
      _ => return Err("第 \{line} 行电平只允许 0 或 1。")
    }
    if times.is_empty() {
      origin = t
    }
    let us = (t - origin) * scale
    if !us.is_finite() || us > 3.6e9 {
      return Err("采集跨度超过 1 小时，请核对单位。")
    }
    if us <= last {
      return Err("第 \{line} 行时间必须严格递增。")
    }
    last = us
    if levels.is_empty() || bit != levels[levels.length() - 1] {
      times.push(us)
      levels.push(bit)
    }
    if times.length() > 40001 {
      return Err("超过 4 万次跳变，请截取更短的波形。")
    }
  }
  if last <= 0.0 || times.length() < 2 {
    return Err(
      "没有足够的电平变化。请保留起始位前的空闲高电平和最后一个采样点。",
    )
  }
  Ok({ times, levels, duration: last, })
}

///|
/// Sample at bit centers. An observed low tail is not an infinite stop bit.
fn decode(
  trace : Trace,
  rate : Int32,
  mode : String,
  limit : Int32,
) -> (Array[Frame], Int32) {
  let width = 1000000.0 / rate.to_double()
  let data = if mode.has_prefix("7") { 7 } else { 8 }
  let parity = !mode.contains("N")
  let stop = if mode.has_suffix("2") { 2 } else { 1 }
  let stop_at = data + 1 + (if parity { 1 } else { 0 })
  let count = stop_at + stop
  let frames = []
  let mut skipped = 0
  let mut pos = 1
  let ts = trace.times
  while pos < ts.length() && frames.length() < limit {
    if trace.levels[pos] == 1 {
      pos += 1
      continue
    }
    let start = ts[pos]
    let mut value = 0
    let mut check = if mode.contains("O") { 1 } else { 0 }
    let bits = []
    let errors = []
    let mut cursor = pos
    for slot in 0..<count {
      let center = start + (slot.to_double() + 0.5) * width
      if center > trace.duration + 0.0000001 {
        errors.push("short")
        break
      }
      while cursor + 1 < ts.length() && ts[cursor + 1] <= center {
        cursor += 1
      }
      let b = trace.levels[cursor]
      if slot == 0 && b != 0 {
        break
      }
      bits.push(b)
      if slot > 0 && slot <= data {
        value += b << (slot - 1)
        check = check ^ b
      } else if parity && slot == data + 1 && b != check {
        errors.push("parity")
      } else if slot >= stop_at && b != 1 && !errors.contains("stop") {
        errors.push("stop")
      }
    }
    if bits.is_empty() && errors.is_empty() {
      skipped += 1
      pos += 1
      continue
    }
    frames.push({ start, value, bits, errors, })
    pos = cursor + 1
  }
  (frames, skipped)
}

///|
/// Score run widths against integer multiples and cross-check framing.
/// Reward single-bit runs to distinguish exact harmonics. No probability claim.
fn fit(trace : Trace, rate : Int32, mode : String) -> Fit {
  let ts = trace.times
  let mut matched = 0.0
  let mut single = 0
  let n = (ts.length() - 2).max(0).min(1200)
  for i in 1..<(n + 1) {
    let units = (ts[i + 1] - ts[i]) * rate.to_double() / 1000000.0
    let k = units.round()
    if k >= 1.0 && k <= 13.0 {
      let residual = (units - k).abs()
      matched += (1.0 - residual * 2.5).max(0.0)
      if k == 1.0 && residual < 0.2 {
        single += 1
      }
    }
  }
  let (frames, skipped) = decode(trace, rate, mode, 80)
  let valid = frames.filter(f => f.errors.is_empty()).length()
  let quality = valid.to_double() /
    (frames.length() + skipped).max(1).to_double()
  let denom = n.max(1).to_double()
  let score = 65.0 * matched / denom +
    20.0 * single.to_double() / denom +
    15.0 * quality
  { rate, score, }
}

///|
fn run(
  csv : String,
  scale : Double,
  forced : Int32,
  mode : String,
) -> Result[Report, String] {
  if !["8N1", "8E1", "8O1", "8N2", "7E1", "7O1"].contains(mode) {
    return Err("不支持该帧格式。")
  }
  if forced < 0 ||
    forced > 4000000 ||
    (forced > 0 && forced < 50) ||
    !scale.is_finite() ||
    scale <= 0.0 {
    return Err(
      "检查时间单位与波特率，手动范围为 50–4000000。",
    )
  }
  let trace = match parse_trace(csv, scale) {
    Ok(v) => v
    Err(e) => return Err(e)
  }
  let rates = [
    300, 600, 1200, 2400, 4800, 9600, 14400, 19200, 28800, 38400, 57600, 115200,
    230400, 460800, 921600, 1000000, 2000000,
  ]
  let fits = rates.map(r => fit(trace, r, mode))
  fits.sort_by((a, b) => b.score.compare(a.score))
  let rate = if forced == 0 { fits[0].rate } else { forced }
  let (frames, ignored) = decode(trace, rate, mode, 20001)
  if frames.is_empty() {
    return Err(
      "未识别到起始位，请检查单位、极性和波特率。",
    )
  }
  let faults = frames.filter(f => !f.errors.is_empty()).length()
  let uncertain = forced == 0 &&
    (
      trace.times.length() < 12 ||
      frames.length() < 2 ||
      fits[0].score < 58.0 ||
      fits[0].score - fits[1].score < 6.0 ||
      faults * 2 >= frames.length()
    )
  Ok({
    timing: measure(trace, frames, rate),
    trace,
    frames,
    rate,
    uncertain,
    fits,
    faults,
    ignored,
    mode,
  })
}

///|
#export_name("analyze")
pub fn analyze(
  csv : String,
  scale : Double,
  forced : Int32,
  mode : String,
) -> String {
  match run(csv, scale, forced, mode) {
    Ok(report) => @json.to_json(report).stringify()
    Err(e) => @json.to_json(e).stringify()
  }
}
