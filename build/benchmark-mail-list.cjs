'use strict';
const {performance}=require('node:perf_hooks');
const {pruneMessageKeys}=require('../app/mail-list.js');
const {threadKey}=require('../app/conversations.js');
const median=fn=>{fn();const timings=[];for(let i=0;i<5;i++){const t=performance.now();fn();timings.push(performance.now()-t);}return timings.sort((a,b)=>a-b)[2].toFixed(2);};
console.log('Synthetic JS algorithm benchmark (median ms, not native rendering/network performance)');
for(const n of [1000,10000,50000,100000]){
 const rows=Array.from({length:n},(_,i)=>({accountId:'a',folder:'INBOX',uidValidity:'1',uid:i,key:String(i),date:new Date(1760000000000+(n-i)*1000).toISOString(),references:'<root@example.org>'}));
 const keys=new Set(rows.map(x=>x.key));
 console.log(JSON.stringify({rows:n,selectionMs:median(()=>pruneMessageKeys(keys,rows,x=>x.key)),threadRootMs:median(()=>threadKey(rows))}));
}
