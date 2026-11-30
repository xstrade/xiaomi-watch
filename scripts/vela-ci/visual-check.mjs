export function changedRatio (base,current,width,height) {
  if (!base || !current || base.length!==current.length || width<1 || height<1) {
    throw new Error('Screenshot dimensions do not match')
  }
  const pixels=width*height
  if(base.length!==pixels*4)throw new Error('Invalid RGBA size')
  let changed=0,visible=0
  for(let p=0;p<pixels;p++){
    const i=p*4
    const d=Math.max(Math.abs(base[i]-current[i]),Math.abs(base[i+1]-current[i+1]),Math.abs(base[i+2]-current[i+2]))
    if(d>25)changed++
    if(current[i]>55||current[i+1]>55||current[i+2]>55)visible++
  }
  return {changedRatio:changed/pixels,visibleRatio:visible/pixels}
}

/** Portion of dark pixels in the upper center of a watch screenshot.
 * The default Vela watch face is bright in this area, while Stock Watch uses
 * an intentionally dark #0E1116 background. Exclude the round black corners.
 * This catches clock-hand movement misclassified as an app opening.
 */
export function darkTopRatio (rgba,width,height) {
  if (!rgba || rgba.length !== width*height*4) throw new Error('Invalid RGBA screen')
  const left=Math.floor(width*0.21),right=Math.floor(width*0.79)
  const top=Math.floor(height*0.11),bottom=Math.floor(height*0.32)
  let dark=0,total=0
  for(let y=top;y<bottom;y++)for(let x=left;x<right;x++){
    const i=4*(y*width+x)
    if(Math.max(rgba[i],rgba[i+1],rgba[i+2])<80)dark++
    total++
  }
  return dark/total
}

/** Fraction of visible gray input-key surfaces in the lower center of a round display.
 * Unlike bright-pixel-only checks, dark gray keys are intentionally counted.
 */
export function keyboardSurfaceRatio (rgba,width,height) {
  if (!rgba || rgba.length!==width*height*4 || width<1 || height<1) throw new Error('Invalid screenshot')
  const left=Math.floor(width*0.06),right=Math.floor(width*0.94)
  const top=Math.floor(height*0.40),bottom=Math.floor(height*0.96)
  let key=0,total=0
  for(let y=top;y<bottom;y++)for(let x=left;x<right;x++){
    const i=(y*width+x)*4
    const mx=Math.max(rgba[i],rgba[i+1],rgba[i+2])
    const mn=Math.min(rgba[i],rgba[i+1],rgba[i+2])
    if(mx>=29&&mx<110&&mx-mn<35)key++
    total++
  }
  return key/total
}
