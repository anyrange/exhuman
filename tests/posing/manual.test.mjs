import {addonPath} from '../../services/addon-path.mjs'
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {readFileSync} from 'node:fs'
import {Quaternion,Vector3} from 'three'
import {rig} from '../../scripts/qa/shape.mjs'
import {loadBody,presets} from '../../src/body/index.js'
import {project,calculate} from '../../src/app/models.js'
import {bundle,readProject,normalizeProject} from '../../src/app/storage.js'
import {restoreTab} from '../../src/app/reset.js'
import {neutralState} from '../../src/rig/schema.js'

const bytes=file=>readFileSync(addonPath(file))
const vec=(buffer,index)=>new Vector3().fromArray(buffer,3*index)
const near=(a,b)=>assert.ok(a.distanceTo(b)<.00001,'expected '+b.toArray()+' got '+a.toArray())
for(const engine of ['epic','momentum']){
  test(engine+' joint moves follow rotated parents and survive saving, grounding and reset',async()=>{
    const epic=engine==='epic'
    const body=epic?await rig():{...await loadBody({bytes:bytes('body/momentum.fmr')}),presets}
    const s=project(undefined,engine),base=structuredClone(s)
    const [elbow,wrist,other]=epic?['lowerarm_l','hand_l','hand_r']:['l_lowarm','l_wrist','r_wrist']
    const index=id=>body.jointNames.indexOf(id)
    const point=(m,id)=>vec(m.joints,index(id))
    const start=point(calculate(body,s),wrist)
    s.angles[elbow]=[0,24,15]
    const frame=calculate(body,s)
    const hand=point(frame,wrist),opposite=point(frame,other)
    assert.ok(hand.distanceTo(start)>.02)
    const world=(id,d)=>new Vector3(...d).applyQuaternion(new Quaternion().fromArray(frame.rotations,4*body.parents[index(id)]).normalize())
    const lift=[0,.15,0],arm=[.03,.02,-.01],palm=[0,0,.018]
    const a=world(elbow,arm),b=world(wrist,palm),up=new Vector3(...lift)
    const vertex=vec(frame.positions,0)
    s.translations[body.jointNames[0]]=lift
    const raised=calculate(body,s)
    near(vec(raised.positions,0),vertex.add(up))
    s.translations[elbow]=arm;s.translations[wrist]=palm
    const saved=await readProject(await bundle(s))
    assert.deepEqual(saved.angles,s.angles)
    assert.deepEqual(saved.translations,s.translations)
    const edited=calculate(body,saved)
    near(point(edited,wrist),hand.add(up).add(a).add(b))
    near(point(edited,other),opposite.add(up))
    if(epic)assert.deepEqual(neutralState(saved).translations,{})
    restoreTab(saved,base,'Pose')
    near(point(calculate(body,saved),wrist),start)
    assert.deepEqual(saved.translations,{})
    assert.throws(()=>normalizeProject({...base,translations:{head:[1,2]}}),/translations/)
  })
}
