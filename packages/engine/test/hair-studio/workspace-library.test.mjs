import test from 'node:test'
import assert from 'node:assert/strict'

// Stub only the browser APIs. Run the real controller, importer and storage.
const globals=['IDBKeyRange','indexedDB','document','window','IntersectionObserver']
const original=globals.map(name=>Object.getOwnPropertyDescriptor(globalThis,name))
test.after(()=>globals.forEach((name,i)=>{
  if(original[i])Object.defineProperty(globalThis,name,original[i])
  else delete globalThis[name]
}))

const db=new Map()
globalThis.IDBKeyRange={bound:(lo,hi)=>({lo,hi})}
globalThis.indexedDB={
  open(){
    const q={result:{transaction:([table],mode)=>{
      assert.equal(table,'assets')
      const t={objectStore:()=>({
        getAll:({lo,hi})=>({result:[...db].filter(([key])=>key>=lo&&key<=hi).map(([,val])=>structuredClone(val))}),
        get:key=>({result:structuredClone(db.get(key))}),
        put:(val,key)=>{
          assert.equal(mode,'readwrite')
          db.set(key,structuredClone(val))
          return {result:key}
        }
      })}
      queueMicrotask(()=>t.oncomplete())
      return t
    }}}
    queueMicrotask(()=>q.onsuccess())
    return q
  }
}

class Element {
  constructor(tag){this.tag=tag;this.children=[];this.attrs={};this.className='';this.hidden=false}
  get isConnected(){return this.tag==='root'||!!this.parent?.isConnected}
  get textContent(){return this.children.map(c=>c instanceof Element?c.textContent:c).join('')}
  set textContent(str){this.replaceChildren(str)}
  append(...children){for(const node of children)this.appendChild(node)}
  appendChild(node){if(node instanceof Element)node.parent=this;this.children.push(node)}
  prepend(...children){for(const node of children.reverse()){node.parent=this;this.children.unshift(node)}}
  replaceChildren(...children){for(const n of this.children)if(n instanceof Element)n.parent=null;this.children=[];this.append(...children)}
  replaceWith(node){this.parent.children[this.parent.children.indexOf(this)]=node;node.parent=this.parent;this.parent=null}
  setAttribute(k,v){this.attrs[k]=String(v)}
  getAttribute(k){return this.attrs[k]??null}
  querySelectorAll(sel){
    const matches=n=>sel[0]==='.'?n.className.split(' ').includes(sel.slice(1)):n.tag===sel
    return this.children.filter(n=>n instanceof Element).flatMap(n=>[...(matches(n)?[n]:[]),...n.querySelectorAll(sel)])
  }
  querySelector(sel){return this.querySelectorAll(sel)[0]||null}
  click(){if(!this.disabled)return this.onclick?.()}
  async decode(){}
}
globalThis.document={createElement:tag=>new Element(tag),createElementNS:(_,tag)=>new Element(tag)}
globalThis.window=new EventTarget()
class Observer {
  static last
  constructor(callback){this.callback=callback;this.targets=new Set();Observer.last=this}
  observe(target){this.targets.add(target)}
  unobserve(target){this.targets.delete(target)}
  disconnect(){this.targets.clear()}
  intersect(target,isIntersecting=true){this.callback([{target,isIntersecting}])}
}
globalThis.IntersectionObserver=Observer
