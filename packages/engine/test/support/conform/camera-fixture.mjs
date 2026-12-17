import {OrthographicCamera,PerspectiveCamera} from 'three'
import {cameraForScan,customFaceCurves,customFaceLandmarks,projectScanPoint} from '../../../src/conform/custom/index.js'

export function bodyViews(b,scan){
  return [[0,95,350],[310,108,0]].map(pos=>{
    const camera=new PerspectiveCamera(44,1,1,1000)
    camera.position.set(...pos)
    camera.lookAt(0,85,0)
    const v=cameraForScan(camera,1024,1024)
    const point=xyz=>projectScanPoint(v,xyz).screenPosition
    v.constraints=scan.keypoints.map(k=>({index:k.index,screenPosition:point(k.position),weight:160}))
    for(const name of ['upperarm_l','upperarm_r','pelvis','hand_l','head','foot_l']){
      const index=b.jointNames.indexOf(name)
      const xyz=b.jointBase.slice(3*index,3*index+3).map((v,k)=>v*.914+[3.7,-1.15,2.8][k])
      v.constraints.push({index,isJoint:true,screenPosition:point(xyz),weight:125})
    }
    return v
  })
}

export function headView(scan,ortho=false){
  const camera=ortho?new OrthographicCamera(-18,18,18,-18,1,600):new PerspectiveCamera(18,1,1,600)
  camera.position.set(0,143,120)
  camera.lookAt(0,143,0)
  const v=cameraForScan(camera,1024,1024)
  const points=customFaceLandmarks.filter(k=>/eye_corner|mouth_corner|lip_|philtrum|browmiddle/.test(k.name))
  v.landmarks=points.map(({index,name})=>{
    const {position}=projectScanPoint(v,scan.truth.subarray(3*index,3*index+3))
    return {name,index,position}
  })
  return v
}

export function contourView(scan,ortho=false){
  const v=headView(scan,ortho)
  v.curves=customFaceCurves.filter(c=>/^crv_(eyelid_(lower|upper)|lip_(lower_outer|upper_outer|philtrum)|nasolabial)_[lr]$/.test(c.name)).map(c=>({
    name:c.name,
    points:c.indices.map(i=>projectScanPoint(v,scan.truth.subarray(3*i,3*i+3)).position)
  }))
  return v
}
