// exhuman boots straight into the editor: no usage counts, welcome screen,
// hosted workspace or Companion pairing. exh opens projects and presets.
async function start(){
  try{
    // Verify the local character files once per launch, before evaluating
    // any module that reads their tables.
    const {characterBase,missingCharacter}=await import('../services/character-catalog.mjs')
    const response=await fetch(characterBase,{cache:'no-store'})
    if(!response.ok||missingCharacter((await response.json()).present).length)
      throw Error('Local character files need preparation.')
    await import('./epic/tables.js')
  }catch{
    const panel=document.createElement('section')
    panel.className='pack-message'
    panel.innerHTML=`<img src="./humanoit.png" alt="" width="44" height="44">
      <h1>Local character data required</h1>
      <p>This editor needs a licensed character pack, stored separately from the code.</p>
      <p>Run exh setup in a terminal to review the terms and download the files.</p>
      <button type="button">Try again</button> <a href="./licenses/index.html">Licenses and credits</a>`
    panel.querySelector('button').onclick=()=>location.reload()
    document.querySelector('#app').replaceChildren(panel)
    return
  }
  const {start:open}=await import('./app/editor.js')
  await open()
}
start()
