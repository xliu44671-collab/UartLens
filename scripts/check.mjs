// Independent fixed-frequency transmitter. No calls to the MoonBit sample generator.
import { analyze } from '../_build/js/release/build/uartlens.js'
import assert from 'node:assert/strict'
let total = 0
for (const rate of [
  300, 600, 1200, 2400, 4800, 9600, 14400, 19200, 28800, 38400, 57600, 115200, 230400, 460800, 921600,
  1000000, 2000000,
]) {
  for (const mode of ['8N1', '7E1', '7O1', '8O1', '8E1', '8N2']) {
    const wire = [1, 1],
      words = []
    for (let i = 0; i < 2 ** Number(mode[0]); i++) {
      const bits = i.toString(2).padStart(Number(mode[0]), '0').split('').reverse().map(Number)
      if (mode[1] !== 'N') bits.push((bits.reduce((a, b) => a + b, 0) + Number(mode[1] === 'O')) % 2)
      wire.push(0, ...bits, 1)
      if (mode[2] === '2') wire.push(1)
      words.push(i)
    }
    wire.push(1)
    // Mild deterministic timing jitter, edge rows only.
    const rows = wire
      .map((b, i) =>
        i && b === wire[i - 1] && i !== wire.length - 1
          ? ''
          : ((i + 0.025 * Math.sin(i * 13)) / rate).toFixed(11) + ',' + b,
      )
      .filter(Boolean)
    const out = JSON.parse(analyze(rows.join('\n'), 1e6, 0, mode))
    assert.equal(out.rate, rate, mode + ' at ' + rate)
    assert.equal(out.faults, 0)
    assert.deepEqual(
      out.frames.map((f) => f.value),
      words,
    )
    total += words.length
  }
}
console.log('17 rates × 6 modes, ' + total + ' bytes verified with timing jitter')
