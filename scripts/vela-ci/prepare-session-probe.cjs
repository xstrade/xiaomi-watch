#!/usr/bin/env node
'use strict'
// Disposable emulator fixture only; the release workspace is never instrumented.
const fs = require('node:fs')
const path = require('node:path')
const defaultRoot = path.resolve(__dirname, '../../apps/stock-watch/src')
function replaceOnce(source, anchor, value, label) {
  if (!source.includes(anchor) || source.indexOf(anchor) !== source.lastIndexOf(anchor)) {
    throw new Error(label + ' changed; refuse unsafe fixture patch')
  }
  return source.replace(anchor, value)
}
function prepareSession(root = defaultRoot, mode = process.env.VELA_SCREENSHOT_MODE) {
  const mp = path.join(root, 'manifest.json')
  const lp = path.join(root, 'pages/login/login.ux')
  const hp = path.join(root, 'pages/index/index.ux')
  const manifest = JSON.parse(fs.readFileSync(mp, 'utf8'))
  if (manifest.package !== 'com.xstrade.s4stocks') throw new Error('Fixture requires a clean production source copy')
  let login = fs.readFileSync(lp, 'utf8')
  let home = fs.readFileSync(hp, 'utf8')
  login = replaceOnce(login, '  onShow () { this.checkSession() },', `  onShow () {
    storage.set({
      key: 'session_token', value: 'CI_DUMMY_NOT_A_JWT',
      success: function () {
        storage.get({
          key: 'session_token',
          success: function (raw) {
            if (typeof raw !== 'string' || raw !== 'CI_DUMMY_NOT_A_JWT') {
              console.error('CI_SESSION_RAW_READ_FAILED')
              return
            }
            console.info('CI_SESSION_RAW_READ_OK')
            router.replace({uri:'/pages/index'})
          },
          fail: function () { console.error('CI_SESSION_READ_ERROR') }
        })
      },
      fail: function () { console.error('CI_SESSION_WRITE_ERROR') }
    })
  },`, 'Login onShow')
  const hook = '  checkSyncNotice () {\n'
  home = replaceOnce(home, hook, hook + '    // No production API access in this emulator fixture.\n    return\n', 'Home sync')
  const anchor = '  <div class="page">'
  const banner = '<div class="ci-session-marker" if="{{loggedIn && sessionReady}}"><text class="ci-marker-text">会话已恢复</text></div>'
  home = replaceOnce(home, anchor, anchor + '\n    ' + banner, 'Home root')
  // Navigation indicators are out-of-flow and inside the round safe area.
  // Other modes retain the centre click target used by smoke.mjs.
  const geometry = mode === 'navigation'
    ? 'left:130px;top:28px;width:108px;height:24px;'
    : 'left:106px;top:110px;width:268px;height:32px;'
  const fontSize = mode === 'navigation' ? 14 : 19
  home = replaceOnce(home, '</style>', `
.ci-session-marker {position:absolute;${geometry}background-color:#00EC88;border-radius:8px;align-items:center;justify-content:center;}
.ci-marker-text {font-size:${fontSize}px;color:#0E1116;font-weight:bold;}
</style>`, 'Home styles')
  if (mode === 'controls') {
    home = replaceOnce(home, banner,
      '<div class="ci-session-marker" if="{{loggedIn && sessionReady && !probeClicks}}" onclick="onProbeClick"><text class="ci-marker-text">点击这里测试</text></div>\n' +
      '    <div class="ci-click-marker" if="{{loggedIn && sessionReady && probeClicks}}" onclick="onProbeClick"><text class="ci-marker-text">点击事件成功</text></div>', 'Session marker')
    home = replaceOnce(home, '  private: {', '  private: {\n    probeClicks: 0,', 'Home private')
    home = replaceOnce(home, '  openLogin () {', "  onProbeClick () {\n    this.probeClicks++\n    console.info('CI_PROBE_CLICKED')\n  },\n  openLogin () {", 'Home login action')
    home = replaceOnce(home, '</style>', '.ci-click-marker {position:absolute;left:106px;top:110px;width:268px;height:32px;background-color:#FFAA28;border-radius:8px;align-items:center;justify-content:center;}\n</style>', 'Control styles')
  }
  manifest.package = 'com.xstrade.watch.sessionprobe'
  manifest.name = '会话测试'
  manifest.router.entry = 'pages/login'
  fs.writeFileSync(mp, JSON.stringify(manifest, null, 2) + '\n')
  fs.writeFileSync(lp, login)
  fs.writeFileSync(hp, home)
}
module.exports = { prepareSession, replaceOnce, defaultRoot }
if (require.main === module) {
  prepareSession()
  console.log('Prepared isolated no-credential Vela session fixture')
}
