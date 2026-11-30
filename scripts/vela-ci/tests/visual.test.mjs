import {test} from 'node:test'
import assert from 'node:assert/strict'
import {changedRatio,darkTopRatio,keyboardSurfaceRatio} from '../visual-check.mjs'
test('unchanged dark screen is not a successful rendering',()=>{
  const image=Buffer.alloc(4*4*4)
  const x=changedRatio(image,image,4,4)
  assert.equal(x.changedRatio,0)
  assert.equal(x.visibleRatio,0)
})
test('changed and visible pixels are detected',()=>{
  const base=Buffer.alloc(2*2*4),next=Buffer.from(base)
  next[0]=255;next[1]=255;next[2]=255
  const x=changedRatio(base,next,2,2)
  assert.equal(x.changedRatio,0.25)
  assert.equal(x.visibleRatio,0.25)
})
test('invalid pixel buffer fails',()=>{
  assert.throws(()=>changedRatio(Buffer.alloc(8),Buffer.alloc(16),2,2))
})

test('white watch-face image is not mistaken for a dark Stock Watch page',()=>{
  const width=10,height=10
  const white=Buffer.alloc(width*height*4,255)
  const black=Buffer.alloc(width*height*4,0)
  assert.ok(darkTopRatio(white,width,height)<0.05)
  assert.ok(darkTopRatio(black,width,height)>0.95)
})

test('dark gray keyboard has measurable key surfaces while blank page does not',()=>{
  const w=20,h=20
  const blank=Buffer.alloc(w*h*4)
  for(let i=0;i<blank.length;i+=4){blank[i]=14;blank[i+1]=17;blank[i+2]=22;blank[i+3]=255}
  assert.ok(keyboardSurfaceRatio(blank,w,h)<0.01)
  const keys=Buffer.from(blank)
  for(let y=9;y<18;y++)for(let x=2;x<18;x++){
    const i=4*(y*w+x)
    keys[i]=38;keys[i+1]=38;keys[i+2]=38
  }
  assert.ok(keyboardSurfaceRatio(keys,w,h)>0.4)
  assert.throws(()=>keyboardSurfaceRatio(Buffer.alloc(10),w,h))
})
