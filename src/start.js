import {startUsage} from './platform/web/usage.js'

// Check for the licensed local pack before evaluating any dependent modules.
// A standalone build must still explain what is needed without a failed boot.
const entries={
  editor:async choice=>(await import('./app/editor.js')).start(choice),
  body:()=>import('./main.js'),
  lab:()=>import('./lab.js'),
  face:()=>import('./precision/studio.js')
}
async function start(){
  const entry=document.querySelector('#app[data-entry]').dataset.entry
  const web=import.meta.env.MODE==='web'
  const editorReady=web&&entry==='editor'?startUsage():undefined
  if(web&&entry==='editor'){
    const {openProjectStore}=await import('./platform/web/project-store.js')
    await openProjectStore()
  }
  let choice
  if(entry==='editor'){
    // Existing preset, project and automation links still open directly.
    const home=location.pathname.endsWith('/')||location.pathname.endsWith('/index.html')
    const url=new URL(location.href)
    const coffee=url.searchParams.get('coffee')
    const returned=coffee==='thanks'||coffee==='cancelled'
    if(returned){
      url.searchParams.delete('coffee')
      url.searchParams.delete('tier')
      url.pathname='/'
      history.replaceState(history.state,'',url)
    }
    if(returned||home&&!location.search){
      const {welcome}=await import('./app/welcome.js')
      choice=await welcome(coffee==='thanks')
    }
    // Reload during engine startup must still point to the selected file.
    // Never serialize an external file or a thumbnail into history.
    const workspace=choice?.file?{file:choice.file,folderId:choice.folderId}:choice?.id?{id:choice.id}:choice?.fresh?{draft:true,fresh:true}:null
    history.replaceState(workspace?{workspace}:history.state,'',(web&&!location.pathname.endsWith('/editor')?'./editor.html':'./editor')+location.search+location.hash)
  }
  if(web){
    const {openWebWorkspace}=await import('./platform/web/start.js')
    await openWebWorkspace(entry)
  }
  try{
    // Verify once per workspace launch, without hashing the whole pack again
    // for every worker that requests tables.
    if(!web){
      const {characterBase,missingCharacter}=await import('../services/character-catalog.mjs')
      const response=await fetch(characterBase,{cache:'no-store'})
      // A dev server started before setup was added returns its HTML shell
      // for an unknown route. Leave its existing table reader operational.
      const legacy=response.status===404||response.headers.get('content-type')?.includes('text/html')
      if(!legacy&&(!response.ok||missingCharacter((await response.json()).present).length))
        throw Error('Local character files need preparation.')
    }
    await import('./epic/tables.js')
  }catch{
    const panel=document.createElement('section')
    panel.className='pack-message'
    panel.innerHTML=`<img src="./humanoit.png" alt="" width="44" height="44">
      <h1>Local character data required</h1>
      <p>This edition of Humanoit needs a licensed character pack. The pack is stored separately from the editor.</p>
      <p>Choose Set up packages to download missing character files.</p>
      <button type="button">Try again</button> <a href="./licenses/index.html">Licenses and credits</a>`
    if(web)panel.querySelectorAll('p')[1].textContent='Reconnect the local character pack and check its Runtime and Tables folders.'
    const retry=panel.querySelector('button')
    retry.onclick=()=>location.reload()
    if(!web){
      const setup=document.createElement('button')
      setup.type='button'
      setup.textContent='Set up packages'
      setup.onclick=async()=>{
        try{
          const {characterSetup}=await import('./app/character-setup.js')
          if((await characterSetup({startup:true}))?.coreReady)location.reload()
        }catch(error){panel.querySelectorAll('p')[1].textContent=error.message}
      }
      retry.before(setup)
    }
    const app=document.querySelector('#app')
    app.replaceChildren(panel)
    return
  }
  await entries[entry](choice)
  if(document.documentElement.dataset.ready==='true')editorReady?.()
}
start()
