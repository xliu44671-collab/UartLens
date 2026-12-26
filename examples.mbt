///|
/// Synthetic captures. Each stop fault is followed by a separate idle bit.
#export_name("sample")
pub fn sample(kind : Int32) -> String {
  let data = [85, 65, 82, 84, 32, 76, 65, 66, 32, 48, 49, 13, 10]
  let tick = if kind == 0 { 1000000.0 / 115200.0 } else { 1000000.0 / 9600.0 }
  let rows = ["time_us,level", "0,1"]
  let mut stamp = 2.0 * tick
  let mut previous = 1
  for index, byte in data {
    let bits = [0]
    let mut parity = 0
    for i in 0..<8 {
      let b = (byte >> i) & 1
      bits.push(b)
      parity = parity ^ b
    }
    if kind == 1 {
      bits.push(if index == 2 || index == 7 { parity ^ 1 } else { parity })
    }
    bits.push(if kind == 2 && index == 3 { 0 } else { 1 })
    bits.push(1)
    for b in bits {
      if b != previous {
        let t = (stamp * 1000.0).round() / 1000.0
        rows.push("\{t},\{b}")
        previous = b
      }
      stamp += tick
    }
  }
  rows.push("\{stamp},1")
  rows.join("\n")
}

///|
fn hex_byte(v : Int32) -> String {
  let s = v.to_string(radix=16).to_upper().to_string()
  if v < 16 {
    "0\{s}"
  } else {
    s
  }
}

///|
/// No imported strings enter the report. All columns are engine-derived.
#export_name("export_csv")
pub fn export_csv(
  csv : String,
  scale : Double,
  forced : Int32,
  mode : String,
) -> String {
  let r = match run(csv, scale, forced, mode) {
    Err(_) => return ""
    Ok(r) => r
  }
  let rows = ["frame,start_us,baud,format,hex,wire_bits,status,rate_source"]
  let source = if forced > 0 {
    "manual"
  } else if r.uncertain {
    "tentative"
  } else {
    "auto"
  }
  for i, f in r.frames {
    let name = if f.errors.contains("short") {
      ""
    } else {
      "0x\{hex_byte(f.value)}"
    }
    let bits = f.bits.map(v => v.to_string()).join("")
    let status = if f.errors.is_empty() { "ok" } else { f.errors.join("+") }
    let t = (f.start * 1000000.0).round() / 1000000.0
    rows.push(
      "\{i+1},\{t},\{r.rate},\{mode},\{name},b\{bits},\{status},\{source}",
    )
  }
  rows.join("\r\n") + "\r\n"
}
