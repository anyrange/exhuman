import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {validate} from '../../../setup/package-store.mjs'
import {checkPython} from '../../../setup/character-head/index.mjs'

test('same-size hairstyle revisions must match one complete size and hash pair',()=>{
  const current=Buffer.from('new'),old=Buffer.from('old')
  const pin=b=>({bytes:b.length,sha256:createHash('sha256').update(b).digest('hex')})
  const record={...pin(current),legacy:pin(old)}
  for(const bytes of [current,old])assert.equal(validate(bytes,record),bytes)
  const changed=Buffer.from(old)
  changed[1]^=1
  assert.throws(()=>validate(changed,record),/checksum/)
  record.legacy.bytes++
  assert.throws(()=>validate(old,record),/checksum/)
})

test('tiny fit differences across a float32 midpoint give identical strands and exact roots',async t=>{
  const {available,python}=await checkPython()
  if(!available)return t.skip('NumPy and SciPy are needed for local hair fitting')
  execFileSync(python,['-IB','-c',`
import numpy as np, runpy
fit=runpy.run_path('../setup/character-grooms/convert.py')['fitted_positions']
roots=np.array([[1.234567,-.987654,155.55555]],dtype='<f4')
a=np.float32(.001)
mid=(float(a)+float(np.nextafter(a,np.float32(1))))/2
samples=np.array([[[1.,2.,3.],[mid,-mid,0.]]])
left=samples-1e-12
right=samples+1e-12
assert left.astype('<f4')[0,1,0]!=right.astype('<f4')[0,1,0]
x,y=fit(left,roots),fit(right,roots)
assert x.tobytes()==y.tobytes()
assert np.array_equal(x[:,0],roots*.01)
assert abs(float(x[0,1,0])-mid*.01)<5e-7
assert np.all(x[0,1,:2]!=0)
assert not np.signbit(x[0,1,2])
`])
})
