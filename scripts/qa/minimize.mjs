// Damped least squares on normalized control coordinates.
export function minimize(size,sample,iterations,progress){
  const dot=(a,b)=>a.reduce((v,x,i)=>v+x*b[i],0)
  let best=sample(Array(size).fill(0)),lambda=1
  progress(best)
  for(let step=0;step<iterations;step++){
    const {x,errors}=best
    const jac=x.map((_,i)=>{
      const shifted=d=>sample(x.map((v,j)=>i===j?v+d:v))
      const d=.12/(1+step*.25)
      const a=shifted(-d),b=shifted(d),width=b.x[i]-a.x[i] || 1
      return a.errors.map((e,j)=>(b.errors[j]-e)/width)
    })
    // Damped normal equations, in units of each control's design spread.
    const gram=jac.map(a=>jac.map(b=>dot(a,b)))
    for(let trial=0;trial<5;trial++){
      const mat=gram.map((r,i)=>[...r.map((a,j)=>a+(i===j?lambda:0)),-dot(jac[i],errors)])
      for(let i=0;i<mat.length;i++){
        const row=mat[i],div=row[i]
        for(let j=i;j<row.length;j++)row[j]/=div
        for(let k=0;k<mat.length;k++)if(k!==i){
          const f=mat[k][i]
          for(let j=i;j<row.length;j++)mat[k][j]-=f*row[j]
        }
      }
      const next=sample(x.map((v,i)=>v+mat[i].at(-1)))
      if(next.cost<best.cost){best=next;lambda=Math.max(.1,lambda*.4);break}
      lambda*=4
    }
    if(best.x===x)break
    progress(best)
  }
  return best.targets
}
