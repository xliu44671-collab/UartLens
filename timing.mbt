///|
/// Timing residuals use only transitions strictly inside a decoded frame.
/// An arbitrary period of idle between frames must not count as clock error.
#derive(ToJson)
struct Timing {
  count : Int32
  mean_abs_pct : Double
  worst_pct : Double
  frame : Int32
  edge_us : Double
  gap_us : Double
  after_frame : Int32
}

///|
/// One linear pass. Each error is a fraction of one unit interval,
/// relative to the nearest ideal bit boundary anchored at the start edge.
fn measure(trace : Trace, frames : Array[Frame], rate : Int32) -> Timing {
  let bit = 1000000.0 / rate.to_double()
  let mut total = 0.0
  let mut count = 0
  let mut worst = 0.0
  let mut frame = 0
  let mut edge_us = 0.0
  let mut gap_us = 0.0
  let mut after_frame = 0
  let mut pos = 0
  for i, f in frames {
    let end = f.start + bit * (f.bits.length().to_double() - 0.5)
    while pos < trace.times.length() && trace.times[pos] <= f.start {
      pos += 1
    }
    while pos < trace.times.length() && trace.times[pos] <= end {
      let delta = (trace.times[pos] - f.start) / bit
      let error = 100.0 * (delta - delta.round()).abs()
      if count == 0 || error > worst {
        worst = error
        edge_us = trace.times[pos]
        frame = i + 1
      }
      total += error
      count += 1
      pos += 1
    }
    if i + 1 < frames.length() && f.errors.is_empty() {
      let idle = frames[i + 1].start -
        f.start -
        bit * f.bits.length().to_double()
      if idle > gap_us && idle > bit * 0.001 {
        gap_us = idle
        after_frame = i + 1
      }
    }
  }
  {
    count,
    mean_abs_pct: total / count.max(1).to_double(),
    worst_pct: worst,
    frame,
    edge_us,
    gap_us,
    after_frame,
  }
}
