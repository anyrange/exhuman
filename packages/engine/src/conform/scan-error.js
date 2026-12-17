// Independent, unsigned closest-triangle distances. A nearest neighbour
// cannot certify that two corresponding anatomical features are identical.
import {BufferGeometry,BufferAttribute,Vector3} from 'three'
import {MeshBVH,CENTER} from 'three-mesh-bvh'
const headVertices=24049
function surface({positionsCm,triangles}){
  const geometry=new BufferGeometry()
  geometry.setAttribute('position',new BufferAttribute(positionsCm,3))
  geometry.setIndex(new BufferAttribute(triangles,1))
  return new MeshBVH(geometry,{strategy:CENTER,indirect:true,maxLeafTris:10})
}
export function scanDistance(positionsCm,target){
  const body=surface(target),head=target.head&&surface(target.head)
  const first=target.variant==='body'&&!head?headVertices:0
  const n=target.variant==='head'?headVertices:positionsCm.length/3,mm=new Float32Array(positionsCm.length/3)
  const v=new Vector3(),hit={point:new Vector3()}
  let ss=0,worst=first,above5=0
  for(let i=first;i<n;i++){
    const bvh=head&&i<headVertices?head:body
    const match=bvh.closestPointToPoint(v.fromArray(positionsCm,i*3),hit)
    if(!match)throw Error('Could not measure this scan.')
    const d=mm[i]=10*match.distance
    ss+=d*d
    if(d>5)++above5
    if(d>mm[worst])worst=i
  }
  const ordered=mm.slice(first,n).sort()
  return {mm,first,count:n-first,worst,rms:Math.sqrt(ss/(n-first)),p95:ordered[Math.floor(.95*ordered.length)],above5}
}
