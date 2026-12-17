// Independent check on the entire outline, including the gaps between
// limbs. Rasterize triangles in image coordinates without reading WebGL
// pixels (lighting, materials, hair and editor overlays do not participate).
export function silhouette({inside,ratio},triangles){
  if(!inside||!(ratio>0&&ratio<=5))return
  const h=512,w=Math.ceil(h*ratio)
  const mask=new Uint8Array(w*h),mesh=new Uint8Array(w*h)
  let area=0
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    if(!inside((x+.5-w/2)/h,.5-(y+.5)/h))continue
    mask[y*w+x]=1;area++
  }
  if(area<500)return
  const pixels=new Float32Array(2*(1+triangles.reduce((a,b)=>Math.max(a,b),0)))
  function fill(a,b,c){
    const ax=pixels[a],ay=pixels[a+1],bx=pixels[b],by=pixels[b+1],cx=pixels[c],cy=pixels[c+1]
    const end=Math.min(h,Math.ceil(cy))
    for(let y=Math.max(0,Math.ceil(ay));y<end;y++){
      const u=ax+(cx-ax)*(y-ay)/(cy-ay)
      const v=y<by?ax+(bx-ax)*(y-ay)/(by-ay):bx+(cx-bx)*(y-by)/(cy-by)
      const left=Math.max(0,Math.ceil(Math.min(u,v))),right=Math.min(w,Math.ceil(Math.max(u,v)))
      if(left<right)mesh.fill(1,y*w+left,y*w+right)
    }
  }
  return (xy,placement)=>{
    mesh.fill(0)
    const scale=h/placement.height
    for(let i=0;i<pixels.length;i+=2){
      pixels[i]=(xy[i]-placement.x)*scale+w/2-.5
      pixels[i+1]=h-.5-(xy[i+1]-placement.y)*scale
    }
    for(let i=0;i<triangles.length;i+=3){
      let a=2*triangles[i],b=2*triangles[i+1],c=2*triangles[i+2]
      if(pixels[a+1]>pixels[b+1])[a,b]=[b,a]
      if(pixels[b+1]>pixels[c+1])[b,c]=[c,b]
      if(pixels[a+1]>pixels[b+1])[a,b]=[b,a]
      fill(a,b,c)
    }
    let overlap=0,union=area
    for(let i=0;i<mesh.length;i++)if(mesh[i]){
      if(mask[i])overlap++
      else union++
    }
    return overlap/union
  }
}

export function improvesOutline(before,after,baseline=before){
  // Improve on the preceding pass in aggregate. Compare each view to
  // the original mesh so the two passes can trade gains between them.
  const gains=before.flatMap((v,i)=>v==null?[]:[after[i]-v])
  return !gains.length||baseline.every((v,i)=>v==null||after[i]>=v-.002)&&
    gains.reduce((a,b)=>a+b,0)>.0005*gains.length
}
