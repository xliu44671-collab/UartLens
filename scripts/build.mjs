import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
const read = (p) => readFileSync(p, 'utf8')
const core = read('_build/js/release/build/uartlens.js')
const names = [...core.matchAll(/([\w$]+) as (analyze|sample|export_csv)\b/g)]
if (names.length !== 3) throw Error('Unexpected MoonBit JS export format')
const bindings = names.map(([, fn, alias]) => 'const ' + alias + ' = ' + fn + ';').join('\n')
const notice = ['LICENSE', 'licenses/core-LICENSE', 'licenses/core-NOTICE'].map(read).join('\n')
const html = read('web/index.html')
  .replace('/* ENGINE */', () => core + '\n' + bindings)
  .replace('/* APP */', () => read('web/app.js'))
mkdirSync('dist', { recursive: true })
writeFileSync(
  'dist/UartLens.html',
  html.replace(
    '</body>',
    () =>
      '<template id="licenses">' +
      notice.replaceAll('&', '&amp;').replaceAll('<', '&lt;') +
      '</template></body>',
  ),
)
