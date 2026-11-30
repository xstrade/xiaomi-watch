'use strict'
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
// Verification executes the real service dependency graph. Pages retain Vela
// imports; the optional root also supports disposable native-probe projects.
module.exports = function loadService (name, overrides = {}, root = path.join(__dirname, '../src')) {
  const source = fs.readFileSync(path.join(root, 'services', name + '.js'), 'utf8')
  const scope = { globalThis: {}, setTimeout, clearTimeout, ...overrides }
  const imports = /^import\s+\{([^}]+)\}\s+from\s+'\.\/([^']+)'\s*$/gm
  const forwards = /^export\s+\{([^}]+)\}\s+from\s+'\.\/([^']+)'\s*$/gm
  const names = Array.from(source.matchAll(/export (?:const|function) (\w+)/g), m => m[1])
  function bind (match, exported) {
    const dependency = module.exports(match[2], overrides, root)
    for (const field of match[1].split(',').map(s => s.trim()).filter(Boolean)) {
      const [original, alias] = field.split(/\s+as\s+/)
      scope[alias || original] = dependency[original]
      if (exported) names.push(alias || original)
    }
  }
  for (const match of source.matchAll(imports)) bind(match, false)
  for (const match of source.matchAll(forwards)) bind(match, true)
  vm.runInNewContext(source.replace(imports, '').replace(forwards, '').replace(/export /g, '') + '\nglobalThis.result={' + names.join(',') + '}', scope)
  return scope.globalThis.result
}
