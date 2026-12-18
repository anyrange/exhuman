import {launcher,saveAs,unsavedChanges} from './nixie/project-dialogs.js'
import {bundle,readProject,listProjects,rememberSavedProject,normalizeProject,saveOutfit,forkProjectHistory,projectExtension} from './storage.ts'
import {engineFor,stateFor} from './runtime.ts'
import {resetPoint} from './reset.ts'
import {thumbnail} from './photo.ts'
import {projectStore,recordVisit} from './project-catalog.js'
const selection='humanoit.workspace'

export function previousWorkspace(){
  // Each tab should reopen its own file if another tab selects a different one.
  try{
    const value=history.state?.workspace??JSON.parse(localStorage.getItem(selection))
    if(value?.file&&value.folderId!==projectStore.id)return null
    return value
  }catch{return null}
}
function select(value){
  try{
    if(value)localStorage.setItem(selection,JSON.stringify(value))
    else localStorage.removeItem(selection)
  }catch{}
  history.replaceState(value?{workspace:value}:null,'')
}

export async function readWorkspaceProject(file,library,folderId=projectStore.id){
  const folder=projectStore.folder
  const {bytes,version,updated}=await projectStore.read(file,folderId)
  const state=await readProject(bytes,library)
  return {state,origin:{...resetPoint(state),file,version,updated,folderId,folder}}
}

// Compare only on project transitions. Solver output is derived when targets
// are pinned, and live camera navigation does not count as a character edit.
function fingerprint(state){
  const {solved,...doc}=state
  if(!Object.keys(state.targets).length)doc.solved=solved
  return JSON.stringify(doc)
}
export function projectWorkspace(ctx){
  const clean=new WeakMap()
  const mark=()=>clean.set(ctx.origin,fingerprint(ctx.s))
  const dirty=()=>clean.has(ctx.origin)&&fingerprint(ctx.s)!==clean.get(ctx.origin)
  function remember(){
    recordVisit(ctx.origin)
    const {file,version,updated,folderId,fresh=false}=ctx.origin
    const {engine,preset}=ctx.s
    // Only restore the generated title. A rename is an unsaved edit, and an
    // imported file's name must never be applied to a reconstructed preset.
    const name=fresh?ctx.origin.state.name:undefined
    select(file?{file,version,updated,engine,folderId}:ctx.saveId?{id:ctx.saveId}:{draft:true,engine,preset,fresh,name})
    if(ctx.saveId)rememberSavedProject(ctx.saveId)
  }

  async function write(file,version,name,folderId){
    // The inert editor and modal protect the snapshot through the disk write.
    const folder=projectStore.folder
    let error
    const ok=await ctx.task('Saving project…',async()=>{
      try{
        if(projectStore.authorize)await projectStore.authorize()
        const snapshot=ctx.snapshot(true)
        const original=snapshot.hairHistoryId
        const copying=original&&!version&&(ctx.origin.file||ctx.saveId||ctx.saved.some(row=>row.state.hairHistoryId===original))
        if(copying)snapshot.hairHistoryId=crypto.randomUUID()
        if(name)snapshot.name=name
        const thumb=await ctx.motion.still(()=>thumbnail(ctx))
        const bytes=await bundle(snapshot,thumb)
        const saved=await projectStore.save(file,bytes,version,folderId)
        if(!saved.version||saved.file!==file)throw Error('Could not verify the saved file.')
        let historyError=false
        if(copying){
          ctx.s.hairHistoryId=snapshot.hairHistoryId
          try{await forkProjectHistory(original,snapshot.hairHistoryId)}
          catch{historyError=true}
        }
        ctx.s.name=snapshot.name
        Object.assign(ctx.origin,resetPoint(snapshot,saved),{file,version:saved.version,folder,folderId})
        mark()
        remember()
        if(ctx.motion.dynamic)ctx.motion.rememberRoutine()
        ctx.repaint();ctx.dom.library()
        ctx.notify(historyError?'Project saved. Could not copy recent hairstyles and outfits.':'Saved '+file,historyError)
        if(snapshot.hairHistoryId&&snapshot.look.clothing!==false&&snapshot.wardrobe?.items.some(i=>i.visible)){
          try{await saveOutfit(snapshot.wardrobe,thumb,snapshot.hairHistoryId)}
          catch{ctx.notify('Project saved. Could not update recent outfits.',true)}
        }
        return true
      }catch(e){error=e}
    })
    if(!ok)throw error||Error('Finish the current operation before saving.')
  }
  async function save(asNew=false){
    if(ctx.loading)return false
    if(ctx.hairPreview){
      ctx.notify('Apply or leave the hairstyle preview before saving the project.')
      return false
    }
    const {file,version,folderId}=ctx.origin
    let message='',retry=false
    if(!asNew&&file&&folderId!==projectStore.id){
      message='This project belongs to another folder. Save a new copy here.'
    }else if(!asNew&&file?.endsWith(projectExtension)){
      try{await write(file,version,undefined,folderId);return true}
      catch(e){
        if(e.status!==409&&projectStore.connected!==false){ctx.error(e);return false}
        retry=e.status!==409
        message=e.message
      }
    }
    const name=asNew&&file?ctx.s.name.slice(0,75)+' copy':ctx.s.name
    return saveAs(name,value=>{
      const target=value+projectExtension
      // A permission retry may update the original file only. Save As and
      // folder changes always create a new file, even for an identical name.
      const expected=retry&&target===file&&folderId===projectStore.id?version:null
      return write(target,expected,value,projectStore.id)
    },message)
  }

  async function guard(){
    if(ctx.loading)return false
    if(dirty()||ctx.hairPreview){
      const choice=await unsavedChanges(ctx.s.name)
      const proceed=choice==='save'?await save():choice==='discard'
      if(!proceed)return false
    }
    // A successful document save still leaves the artist's live test open.
    return ctx.clothing.confirmReplace()
  }
  // Only one scene is live. Park the document and its own undo stack while
  // another project uses the renderer. Keep origin references shared with
  // checkpoints so a Save still advances their reset point.
  let active={},leaving=false
  const sessions=[active]
  function projects(){
    return sessions.map(session=>{
      const current=session===active
      const origin=current?ctx.origin:session.parked.origin
      return {session,current,name:current?ctx.s.name:session.parked.state.name,
        file:origin?.file,folderId:origin?.folderId,folder:origin?.folder,id:origin?.id,modified:!!session.parked?.modified}
    })
  }
  function park(){
    return {state:ctx.snapshot(true),origin:ctx.origin,modified:dirty(),
      tab:ctx.tab,sub:ctx.sub,tabs:ctx.tabs,undo:ctx.undo,redo:ctx.redo,
      collection:ctx.collection,prevCollection:ctx.prevCollection,query:ctx.query}
  }
  async function mount(next){
    const {state,origin,id,tab,sub,tabs={},undo=[],redo=[],collection='studio',prevCollection='studio',query=''}=next
    Object.assign(ctx,{tabs,undo,redo,collection,prevCollection,query})
    await ctx.setup(state,{origin,id,tab,sub,fresh:next.fresh,newProject:true,keep:!!next.undo})
  }
  const activate=state=>switchSession({parked:state})
  async function switchSession(session,closing=false){
    if(session===active)return true
    const next=session.parked
    if(!closing&&ctx.hairPreview)throw Error('Apply or leave the hairstyle preview before switching projects.')
    if(!closing&&!ctx.clothing.confirmReplace())return false
    const current=park()
    const restoreTests=ctx.clothing.clearTests()
    try{
      await mount(next)
    }catch(error){
      restoreTests()
      await mount(current)
      throw error
    }
    if(closing)sessions.splice(sessions.indexOf(active),1)
    else active.parked=current
    if(!sessions.includes(session))sessions.push(session)
    active=session
    active.parked=null
    if(!next.modified)mark()
    remember()
    ctx.drawer(null)
    ctx.repaint()
    if(!ctx.motion.dynamic)ctx.motion.restoreRoutine()
    return true
  }
  function switchTo(session){
    if(session===active)return true
    if(!sessions.includes(session))return false
    return ctx.task('Switching project…',()=>switchSession(session))
  }
  function open(row){
    const {fresh,file,id,preset,external,folderId=projectStore.id}=row
    const match=projects().find(p=>file&&p.file===file&&p.folderId===folderId||id&&p.id===id)
    if(match)return switchTo(match.session)
    if(external)return ctx.importAny(external)
    return ctx.task(fresh?'Creating project…':'Opening '+(file||row.name)+'…',async()=>{
      if(file)return activate(await readWorkspaceProject(file,(await engineFor('epic')).library,folderId))
      if(id){
        ctx.saved=await listProjects()
        const item=ctx.saved.find(saved=>saved.id===id)
        if(!item)throw Error('Browser save unavailable. Refresh the project list.')
        const state=normalizeProject(item.state,(await engineFor(item.state.engine)).library)
        return activate({state,id})
      }
      const engine=row.engine||ctx.s.engine
      const state=stateFor(preset,engine,(await engineFor(engine)).library)
      if(fresh){
        const used=new Set(projects().map(p=>p.name))
        state.name='Untitled'
        for(let i=2;used.has(state.name);i++)state.name='Untitled '+i
      }
      return activate({state,fresh,tab:'Body',sub:'Params'})
    })
  }
  const fresh=()=>open({fresh:true})
  function show(closed=false){
    launcher({closed,open:async row=>{
      // A failed startup leaves no user document behind the recovery picker.
      const placeholder=active
      const opened=await open(row)
      if(opened&&closed&&active!==placeholder)await close(placeholder)
      return opened
    }})
  }
  async function close(session=active){
    if(ctx.loading||!sessions.includes(session))return
    if(session!==active){
      if(!session.parked.modified){
        sessions.splice(sessions.indexOf(session),1)
        ctx.repaint()
        return
      }
      if(!await switchTo(session))return
    }
    if(!await guard())return
    const index=sessions.indexOf(active)
    const neighbor=sessions[index+1]||sessions[index-1]
    if(neighbor)return ctx.task('Closing project…',()=>switchSession(neighbor,true))
    ctx.motion.stop()
    select({closed:true})
    leaving=true
    location.replace('./')
  }
  function forget(id){
    for(const session of sessions){
      if(session.parked?.origin.id===id)Object.assign(session.parked.origin,{id:undefined,updated:undefined})
    }
  }
  window.addEventListener('beforeunload',e=>{
    if(leaving)return
    const input=document.activeElement
    const renaming=input?.matches('.project-name')&&input.value.trim()&&input.value.trim()!==ctx.s.name
    if(dirty()||renaming||ctx.hairPreview||ctx.clothing.hasDraft()||sessions.some(s=>s.parked?.modified)){e.preventDefault();e.returnValue=true}
  })
  return {show,close,save,guard,fresh,mark,remember,dirty,projects,switchTo,open,activate,forget}
}
