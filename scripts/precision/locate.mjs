import {data,get,head} from './measure.mjs'
for(const p of JSON.parse(process.argv[2])){
let min=Infinity,id
for(let i=0;i<24049;i++){const q=get(data.anchor,i),d=q.reduce((d,v,k)=>d+(v-p[k])**2,0);if(d<min){min=d;id=i}}
console.log(id,head.mirrorVertex(id),get(data.anchor,id).map(Math.round))
}
