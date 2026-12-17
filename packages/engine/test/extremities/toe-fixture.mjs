import {toes} from '../../src/extremities/controls.js'
import {normals} from '../../src/math/mesh.js'

// Synthetic mirrored 2-link rays. Two nail samples, an interphalangeal
// blend and a moving pad per ray. No reference geometry or DNA needed.
export function fixture(){
  const jointNames=[],joints=[],rotations=[],p=[],triangles=[]
  const skin={jointIds:[],offsets:[0],weights:[]}
  function joint(id,x,z,sign){
    const i=jointNames.length
    jointNames.push(id+(sign>0?'_l':'_r'))
    joints.push(sign*x,.06,z)
    rotations.push(sign>0?0:1,0,0,sign>0?1:0)
    return i
  }
  for(const sign of [1,-1]){
    joint('ball',.08,0,sign)
    for(const [d,name] of toes.entries()){
      const z=.025*d,base=joint(name+'_01',.10,z,sign),tip=joint(name+'_02',.12,z,sign)
      const start=p.length/3
      for(const [x,y,weight] of [[.10,0,0],[.12,.004,.5],[.136,.004,1],[.14,.004,1],[.14,-.003,1]]){
        p.push(sign*x,.06+y,z)
        if(weight<1){skin.jointIds.push(base);skin.weights.push(1-weight)}
        if(weight>0){skin.jointIds.push(tip);skin.weights.push(weight)}
        skin.offsets.push(skin.weights.length)
      }
      triangles.push(start,start+1,start+4,start+1,start+2,start+4,start+2,start+3,start+4)
    }
  }
  const positions=Float32Array.from(p)
  return {body:{jointNames,triangles},model:{skin,positions,rotations:Float32Array.from(rotations),
    joints:Float32Array.from(joints),normals:normals(positions,triangles),restPositions:positions.slice(),
    restJoints:Float32Array.from(joints),restRotations:Float32Array.from(rotations)}}
}
