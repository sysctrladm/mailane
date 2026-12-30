'use strict';
function mergeMessagePage(existing,incoming){const key=m=>JSON.stringify([m.accountId,m.folder,m.uidValidity,m.uid]);const map=new Map(existing.map(m=>[key(m),m]));for(const m of incoming)if(!map.has(key(m)))map.set(key(m),m);return [...map.values()];}
// Server history is a separate, potentially much larger snapshot than the recent
// cache. Refresh overlapping identities without throwing away loaded older mail.
function mergeSyncedMail(existing,incoming,searching=false){
 const key=m=>JSON.stringify([m.accountId,m.folder,m.uidValidity,m.uid]);
 const map=new Map(existing.map(m=>[key(m),m]));
 for(const fresh of incoming){
  const k=key(fresh),old=map.get(k);
  // Server search can match fields unavailable in cached headers (e.g. body).
  // Do not introduce unverified search results.
  if(old)map.set(k,{...old,...fresh});else if(!searching)map.set(k,fresh);
 }
 return [...map.values()];
}
function pruneMessageKeys(keys,rows,key){if(!keys.size)return new Set();const present=new Set(rows.map(key));return new Set([...keys].filter(k=>present.has(k)));}
function reconcileMessageRows(container,nodes){const keep=new Set(nodes);for(const n of [...container.children])if(!keep.has(n))n.remove();let cursor=container.firstElementChild;for(const n of nodes){if(n===cursor)cursor=cursor.nextElementSibling;else container.insertBefore(n,cursor||null);}}
function sortStarredRows(rows){return rows.map(m=>({m,time:Date.parse(m.date)||0})).sort((a,b)=>b.time-a.time||String(a.m.folder).localeCompare(String(b.m.folder))||b.m.uid-a.m.uid).map(x=>x.m);}
function shouldLoadHistory({scrollTop,scrollHeight,clientHeight},state){return !!(state.next&&!state.busy&&!state.blocked&&clientHeight>0&&(state.allowUnderfill||scrollHeight>clientHeight)&&scrollHeight-clientHeight-scrollTop<=160);}
// Zero means start at the newest server page; null means there is no history
// request to make. The recent cache may contain noncontiguous older flagged
// or unread messages, so do not derive the server cursor from its oldest UID.
function historyPageCursor({serverPage,query,view,total,rows,unreadOnly,unread}){
 if(view==='drafts')return null;
 if(serverPage)return serverPage.query===query.trim()&&serverPage.next?serverPage.next:null;
 if(query.trim()||view==='starred')return null;
 const missing=unreadOnly?Number(unread)>rows.filter(m=>m.unread).length:Number(total)>rows.length;
 return missing?0:null;
}
// A Todo cursor rotates unvisited folders and advances visited ones. An
// identical set of folder/cursor pairs is not progress, even if reordered.
function historyCursorsAdvanced(previous,next){
 if(!Array.isArray(previous)||!Array.isArray(next))return false;
 const old=new Map(previous.map(c=>[c.folder,Number(c.before)]));
 if(next.some(c=>!old.has(c.folder)||!Number.isInteger(Number(c.before))||Number(c.before)<0||(old.get(c.folder)>0&&(Number(c.before)===0||Number(c.before)>old.get(c.folder)))))return false;
 return next.length<previous.length||next.some(c=>Number(c.before)!==old.get(c.folder));
}
// Use the visible order, not the underlying cache order. When auto-marking
// removes the selected row from Unread, find its surviving neighbour in the
// order captured before it was opened. Never wrap at either boundary.
function adjacentMessageKey(visible,current,previous,direction){
 if(!visible.length||![-1,1].includes(direction))return null;
 const index=visible.indexOf(current);
 if(index!==-1)return visible[index+direction]??null;
 if(current==null)return direction===1?visible[0]:visible.at(-1);
 const old=previous.indexOf(current),now=new Set(visible);
 if(old<0)return null;
 for(let i=old+direction;i>=0&&i<previous.length;i+=direction)if(now.has(previous[i]))return previous[i];
 return null;
}
function stackedListHeight(height,preferred){
 const available=Math.max(0,height),minList=Math.min(160,available*.45),maxList=Math.max(minList,available-Math.min(210,available*.55));
 return {list:Math.round(Math.max(minList,Math.min(maxList,preferred??available*.42))),minList,maxList};
}
if(typeof module!=='undefined')module.exports={mergeMessagePage,mergeSyncedMail,pruneMessageKeys,reconcileMessageRows,sortStarredRows,shouldLoadHistory,historyPageCursor,historyCursorsAdvanced,adjacentMessageKey,stackedListHeight};
