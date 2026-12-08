'use strict';
function mergeMessagePage(existing,incoming){const key=m=>JSON.stringify([m.accountId,m.folder,m.uidValidity,m.uid]);const map=new Map(existing.map(m=>[key(m),m]));for(const m of incoming)if(!map.has(key(m)))map.set(key(m),m);return [...map.values()];}
function reconcileMessageRows(container,nodes){const keep=new Set(nodes);for(const n of [...container.children])if(!keep.has(n))n.remove();for(let i=0;i<nodes.length;i++)if(container.children[i]!==nodes[i])container.insertBefore(nodes[i],container.children[i]||null);}
if(typeof module!=='undefined')module.exports={mergeMessagePage,reconcileMessageRows};
