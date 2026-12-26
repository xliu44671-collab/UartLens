///|
test "manual 0xA5 (LSB first), consecutive equal samples" {
  let s = "time_us,rx\n0,1\n10,0\n11,0\n20,1\n30,0\n40,1\n50,0\n70,1\n80,0\n90,1\n110,1"
  let r = run(s, 1.0, 100000, "8N1").unwrap()
  assert_eq(r.frames[0].value, 165)
  assert_eq(r.faults, 0)
  assert_eq(r.trace.times.length(), 9)
}

///|
test "auto 115200; framing and CRLF" {
  let r = run(sample(0), 1.0, 0, "8N1").unwrap()
  assert_eq(r.rate, 115200)
  assert_false(r.uncertain)
  assert_eq(r.frames.length(), 13)
  assert_eq(r.frames[12].value, 10)
  assert_eq(r.faults, 0)
}

///|
test "even parity faults do not corrupt the next byte" {
  let r = run(sample(1), 1.0, 0, "8E1").unwrap()
  assert_eq(r.rate, 9600)
  assert_eq(r.faults, 2)
  assert_eq(r.frames[2].errors[0], "parity")
  assert_eq(r.frames[3].value, 84)
  assert_eq(r.frames[7].errors[0], "parity")
}

///|
test "low stop bit" {
  let r = run(sample(2), 1.0, 0, "8N1").unwrap()
  assert_eq(r.faults, 1)
  assert_eq(r.frames[3].errors[0], "stop")
  assert_eq(r.frames[4].value, 32)
}

///|
test "truncation cannot silently create bits" {
  let s = "0,1\n1,0\n2,1\n3,1"
  let r = run(s, 1.0, 1000000, "8N1").unwrap()
  assert_eq(r.frames[0].errors[0], "short")
  assert_eq(r.frames[0].bits.length(), 2)
  assert_false(export_csv(s, 1.0, 1000000, "8N1").contains("0x"))
}

///|
test "one short false start followed by 0x00" {
  let r = run("0,1\n1,0\n2,1\n20,0\n110,1\n120,1", 1.0, 100000, "8N1").unwrap()
  assert_eq(r.ignored, 1)
  assert_eq(r.frames[0].value, 0)
  assert_eq(r.faults, 0)
}

///|
test "odd parity and milliseconds with a nonzero origin" {
  let r = run(
    "# test\r\nTime [ms],RX\r\n5,1\r\n5.01,0\r\n5.09,1\r\n5.11,1", 1000.0, 100000,
    "7O1",
  ).unwrap()
  assert_eq(r.frames[0].value, 0)
  assert_eq(r.faults, 0)
}

///|
test "second stop low" {
  let r = run("0,1\n1,0\n10,1\n11,0\n12,0", 1.0, 1000000, "8N2").unwrap()
  assert_eq(r.frames[0].errors[0], "stop")
}

///|
test "invalid samples are rejected" {
  for
    s in [
      "", "0,0\n1,0", "1,0\n1,1", "1,1\n2,2", "0,1,1\n2,0,1", "0,1\nNaN,0", "0,1\n-3,0",
      "0,1\nInf,0",
    ] {
    assert_true(run(s, 1.0, 0, "8N1") is Err(_))
  }
  assert_true(run(sample(0), 1.0, 0, "7X2") is Err(_))
  assert_true(run(sample(0), 1.0, -1, "8N1") is Err(_))
}

///|
test "sparse trace always requests confirmation" {
  assert_true(run("0,1\n10,0\n20,1\n110,1", 1.0, 0, "8N1").unwrap().uncertain)
}

///|
test "report header and stable decimal representation" {
  let s = export_csv(sample(1), 1.0, 0, "8E1")
  assert_true(s.contains(",9600,8E1,0x52,"))
  assert_true(s.contains(",parity,auto"))
  assert_eq(s.split("\r\n").count(), 15)
}

///|
test "timing residual excludes idle time" {
  let s = "0,1\n10,0\n21,1\n140,0\n150,1\n250,1"
  let r = run(s, 1.0, 100000, "8N1").unwrap()
  assert_eq(r.timing.count, 2)
  assert_eq(r.timing.frame, 1)
  assert_true((r.timing.worst_pct - 10.0).abs() < 0.00001)
  assert_true((r.timing.mean_abs_pct - 5.0).abs() < 0.00001)
  assert_eq(r.timing.gap_us, 30.0)
  assert_eq(r.timing.after_frame, 1)
}

///|
test "no internal transitions means no timing observations" {
  let r = run("0,1\n1,0\n24,0", 1.0, 1000000, "8N1").unwrap()
  assert_eq(r.timing.count, 0)
  assert_eq(r.timing.frame, 0)
}
