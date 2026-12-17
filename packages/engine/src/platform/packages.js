import {inventory,packageBase} from '../../../setup/package-catalog.mjs'
import {web} from './host.js'
import {currentCompanion,localFetch} from './companion.js'

let mounted
export function mountPackages(present,native){
  mounted={groups:inventory(present),native}
}
export const nativePack=()=>!!mounted?.native
export async function packageStatus(signal){
  if(web&&!currentCompanion()?.connected)return mounted
  if(web&&!currentCompanion().enabled('packages'))await currentCompanion().checkNative(signal??new AbortController().signal,['packages'])
  const response=await localFetch('packages',packageBase,{signal,cache:'no-store'},{interactive:false})
  if(!response.ok||!response.headers.get('content-type')?.includes('application/json'))
    throw Error('Update the local service and check again.')
  const {present,installed}=await response.json()
  return {groups:mounted&&!mounted.native?mounted.groups:inventory(present),installed}
}
