// Helpers shared by editor flows which previously edited inline preferences.
export async function saveSettings(page){
  const dialog=page.getByRole('dialog',{name:'Settings',exact:true})
  const save=dialog.getByRole('button',{name:'Save',exact:true})
  if(await save.isEnabled())await save.click()
  else await dialog.getByRole('button',{name:'Cancel',exact:true}).click()
  await dialog.waitFor({state:'hidden'})
}

export async function exportTextureSize(page,value){
  await page.getByRole('button',{name:'Texture settings',exact:true}).click()
  await page.getByRole('combobox',{name:'Texture size'}).selectOption(String(value))
  await saveSettings(page)
}
