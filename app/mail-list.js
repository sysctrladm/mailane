'use strict';
function mergeMessagePage(existing,incoming){const key=m=>JSON.stringify([m.accountId,m.folder,m.uidValidity,m.uid]);const map=new Map(existing.map(m=>[key(m),m]));for(const m of incoming)if(!map.has(key(m)))map.set(key(m),m);return [...map.values()];}
function reconcileMessageRows(container,nodes){const keep=new Set(nodes);for(const n of [...container.children])if(!keep.has(n))n.remove();for(let i=0;i<nodes.length;i++)if(container.children[i]!==nodes[i])container.insertBefore(nodes[i],container.children[i]||null);}
function sortStarredRows(rows){return [...rows].sort((a,b)=>(Date.parse(b.date)||0)-(Date.parse(a.date)||0)||String(a.folder).localeCompare(String(b.folder))||b.uid-a.uid);}
function shouldLoadHistory({scrollTop,scrollHeight,clientHeight},state){return !!(state.next&&!state.busy&&!state.blocked&&scrollHeight>clientHeight&&scrollHeight-clientHeight-scrollTop<=160);}
if(typeof module!=='undefined')module.exports={mergeMessagePage,reconcileMessageRows,sortStarredRows,shouldLoadHistory};
