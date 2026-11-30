'use strict'
// Screenshot assertions on real rendered tiles, not on a success banner alone.
const fs = require('node:fs')
const path = require('node:path')
const close = (r, g, b, rgb) => Math.abs(r-rgb[0]) <= 5 && Math.abs(g-rgb[1]) <= 5 && Math.abs(b-rgb[2]) <= 5
function count(frame, rect, predicate) {
  let result = 0
  const sx = frame.width/480, sy = frame.height/480
  for (let y=Math.ceil(rect[1]*sy); y<Math.floor(rect[3]*sy); y++) {
    for (let x=Math.ceil(rect[0]*sx); x<Math.floor(rect[2]*sx); x++) {
      const i = (y*frame.width+x)*4
      if (predicate(frame.data[i],frame.data[i+1],frame.data[i+2])) result++
    }
  }
  return result
}
// A numeric quote must not pass merely because coloured pixels are present.
// Reject the three tiny baseline dots produced by native text-overflow.
function trailingDots(frame, rect, predicate) {
  const sx=frame.width/480, sy=frame.height/480
  const runs=[]
  for(let x=Math.ceil(rect[0]*sx);x<Math.floor(rect[2]*sx);x++) {
    let top=Infinity, bottom=-1
    for(let y=Math.ceil(rect[1]*sy);y<Math.floor(rect[3]*sy);y++) {
      const i=(y*frame.width+x)*4
      if(predicate(frame.data[i],frame.data[i+1],frame.data[i+2])) { top=Math.min(top,y);bottom=Math.max(bottom,y) }
    }
    if(bottom<0)continue
    let run=runs[runs.length-1]
    if(!run||x>run.right+1) { run={left:x,right:x,top,bottom};runs.push(run) }
    else { run.right=x;run.top=Math.min(run.top,top);run.bottom=Math.max(run.bottom,bottom) }
  }
  if(runs.length<3)return false
  const last=runs.slice(-3)
  return last.every(r=>r.right-r.left+1<=Math.ceil(4*sx)&&r.bottom-r.top+1<=Math.ceil(5*sy)) &&
    Math.max(...last.map(r=>r.top))-Math.min(...last.map(r=>r.top))<=2 &&
    Math.max(...last.map(r=>r.bottom))-Math.min(...last.map(r=>r.bottom))<=2
}
function checkGrid(frame) {
  if (!Number.isInteger(frame.width) || frame.width < 200 || frame.height !== frame.width || frame.data.length !== frame.width*frame.height*4) {
    throw new Error('Invalid native screenshot dimensions')
  }
  const white = (r,g,b) => r>190 && g>190 && b>190
  const cards = []
  const counts=[3,4,4,3]
  for(let column=0;column<4;column++) for(let row=0;row<counts[column];row++) {
    const y=counts[column]===4 ? Math.round(96+row*269/3) : 129+row*78
    const farY=Math.max(Math.abs(y-240),Math.abs(y+66-240))
    const arcLeft=Math.ceil(240-Math.sqrt(234*234-farY*farY))
    const x=Math.max(22+column*111,arcLeft)
    const right=Math.min(125+column*111,480-arcLeft)
    const name=count(frame,[x,y,right,y+32],white)
    const percent=count(frame,[x,y+31,right,y+66],(r,g,b)=>close(r,g,b,[232,92,103])||close(r,g,b,[53,178,122]))
    const ellipsis=trailingDots(frame,[x,y+31,right,y+66],(r,g,b)=>close(r,g,b,[232,92,103])||close(r,g,b,[53,178,122]))
    cards.push({row,column,name,percent,ellipsis})
  }
  const header=count(frame,[149,60,331,88],white)
  const failures=cards.filter(c=>c.name<20||c.percent<20||c.ellipsis).map(c=>'cell '+c.row+','+c.column)
  if(header<40)failures.push('group heading missing/moved')
  return {width:frame.width,height:frame.height,cards,header,failures,result:failures.length?'failed':'passed'}

}
module.exports = { checkGrid, trailingDots }
if (require.main === module) {
  const file = process.argv[2]
  if (!file) throw new Error('Usage: node grid-check.cjs screenshot.png')
  const { PNG } = require('pngjs')
  const report = checkGrid(PNG.sync.read(fs.readFileSync(file)))
  fs.writeFileSync(path.join(path.dirname(file),'grid-layout.json'),JSON.stringify(report,null,2)+'\n')
  console.log(JSON.stringify(report))
  if (report.result !== 'passed') throw new Error('Native circular four-column grid verification failed: '+report.failures.join('; '))
}
