// Node 24 built-in TypeScript stripping only; no test dependency or generated files in the checkout.
const { stripTypeScriptTypes } = require('node:module')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { spawnSync } = require('node:child_process')
const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'maumpet-demo-test-'))
try {
  fs.writeFileSync(path.join(temporary, 'package.json'), JSON.stringify({type:'module'}))
  for (const relative of ['lib/demo', 'lib/calendar', 'lib/safety', 'lib/mission-period', 'lib/invite-identity', 'lib/room-placement', 'lib/pet-growth', 'lib/mood-timeline', 'copy']) {
    const source = fs.readFileSync(path.join(__dirname, '../src', relative + '.ts'), 'utf8')
    const result = stripTypeScriptTypes(source).replace(/from '(\.[^']+)'/g, (_match, name) => `from '${name}.js'`)
    const output = path.join(temporary, relative + '.js')
    fs.mkdirSync(path.dirname(output), { recursive: true })
    fs.writeFileSync(output, result)
  }
  const test = spawnSync(process.execPath, ['--test', path.join(__dirname, '../tests/demo.test.cjs')], {
    stdio: 'inherit', env: { ...process.env, DEMO_TEST_MODULE: path.join(temporary, 'lib/demo.js') },
  })
  process.exitCode = test.status ?? 1
} finally { fs.rmSync(temporary, { recursive: true, force: true }) }
