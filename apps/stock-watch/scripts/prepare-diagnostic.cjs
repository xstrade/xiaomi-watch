const fs = require('node:fs')
const path = require('node:path')
const variant = process.argv[2]
if (!['static', 'lifecycle', 'router', 'reference'].includes(variant)) throw new Error('Unknown variant')
const root = path.resolve(__dirname, '../src')
const manifestPath = path.join(root, 'manifest.json')
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
manifest.package = 'com.xstrade.s5diag.' + variant
manifest.name = 'S5检测-' + variant
manifest.versionName = '0.1.3'
manifest.versionCode = 4
manifest.router = { entry: 'index', pages: { index: { component: 'index' } } }
if (variant === 'router') manifest.router.pages.Stocks = {component:'index'}
if (variant === 'reference') {
  manifest.router = {entry:'pages/index',pages:{'pages/index':{component:'index',path:'/'}}}
  manifest.minPlatformVersion = 1000
  manifest.deviceTypeList = ['watch']
  manifest.config = {designWidth:480,logLevel:'log'}
}
manifest.features = [{name:'system.router'},{name:'system.fetch'},{name:'system.storage'}]
fs.writeFileSync(manifestPath, JSON.stringify(manifest,null,2))
const styles = '<style>\n.screen { width: 480px; height: 480px; background-color: #142033; flex-direction: column; align-items: center; justify-content: center; }\n.title { color: #ffffff; font-size: 35px; }\n.note { color: #6ee7b7; font-size: 25px; margin-top: 20px; }\n</style>\n'
const templates = {
 static: '<template>\n<div class="screen"><text class="title">S5 静态入口</text><text class="note">A - STATIC</text></div>\n</template>\n'+styles+'<script>\nexport default {}\n</script>\n',
 lifecycle: '<template>\n<div class="screen"><text class="title">S5 生命周期</text><text class="note">{{message}}</text></div>\n</template>\n'+styles+'<script>\nexport default { private: {message:"B - READY"}, onInit () { this.message="B - INIT OK" } }\n</script>\n'
}
if (templates[variant]) fs.writeFileSync(path.join(root,'index/index.ux'),templates[variant])
if (variant === 'reference') {
  const target = path.join(root,'pages/index')
  fs.mkdirSync(target,{recursive:true})
  fs.writeFileSync(path.join(target,'index.ux'), '<template>\n  <div class="page">\n    <text class="title">S5 Reference</text>\n    <text class="subtitle">D - READY</text>\n  </div>\n</template>\n<style>\n.page { width:480px; height:480px; background-color:#111827; flex-direction:column; justify-content:center; align-items:center; }\n.title { font-size:36px; color:#ffffff; }\n.subtitle { font-size:28px; color:#6ee7b7; margin-top:20px; }\n</style>\n<script>\nexport default {}\n</script>\n')
}
console.log('Prepared variant:',variant,manifest.package)
