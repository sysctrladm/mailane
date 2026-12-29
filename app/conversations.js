'use strict';
// IMAP identity identifies a stored copy; RFC Message-ID identifies a link. Never
// join by subject, never cross account boundaries, and keep distinct folder copies.
const conversationKey=m=>JSON.stringify([m.accountId,m.folder,m.uidValidity,m.uid]);
function headerIds(value){
 const text=typeof value==='string'?value.slice(0,65536):'';
 return [...new Set((text.match(/<[^<>\s\x00-\x1f\x7f]{1,998}>/g)||[]).filter(s=>s.includes('@')))].slice(0,256);
}
function conversationIds(m){return [...new Set([...headerIds(m.messageId).slice(0,1),...headerIds(m.references),...headerIds(m.inReplyTo)])];}
// A newly forwarded message starts a separate branch, even if a client
// retains the original message's reply headers. RE: FW: remains a reply.
function forwardRoot(m){return /^\s*(?:fw|fwd)\s*:/i.test(String(m.subject||''));}
function conversationComponents(messages){
 const rows=[...new Map(messages.map(m=>[conversationKey(m),m])).values()],actual=new Map(),inferred=new Map(),nodes=[];
 // Resolve the directed reply chain, not an undirected union of every reference.
 // A stored message's own headers take precedence over inferred missing ancestors.
 // Conflicting parent claims are left unlinked instead of guessing.
 const record=(map,key,parent)=>{if(!map.has(key))map.set(key,parent);else if(map.get(key)!==parent)map.set(key,null);};
 for(const m of rows){
  const mid=headerIds(m.messageId)[0],eligible=!m.draftId&&!!m.accountId,ref=id=>JSON.stringify([m.accountId,id]);
  const key=eligible&&mid?ref(mid):conversationKey(m);nodes.push(key);
  if(!eligible)continue;
  if(forwardRoot(m)){record(actual,key,null);continue;}
  const refs=headerIds(m.references).filter(id=>id!==mid),direct=headerIds(m.inReplyTo).filter(id=>id!==mid).at(-1);
  const parent=direct||refs.at(-1);record(actual,key,parent?ref(parent):null);
  // Reconstruct only the ordered portion of References leading to the direct
  // parent. A conflicting In-Reply-To must not join the stale reference chain.
  const chain=direct?refs.slice(0,refs.indexOf(direct)+1):refs;
  for(let i=1;i<chain.length;i++)record(inferred,ref(chain[i]),ref(chain[i-1]));
 }
 for(const [key,parent] of inferred)if(!actual.has(key))actual.set(key,parent);
 const resolved=new Map();
 function root(key){
  const path=[],seen=new Set();let current=key;
  while(!resolved.has(current)&&!seen.has(current)&&actual.get(current)){seen.add(current);path.push(current);current=actual.get(current);}
  // Malformed cycles keep all their messages under a deterministic key.
  const result=resolved.get(current)||(seen.has(current)?path.slice(path.indexOf(current)).reduce((a,b)=>a<b?a:b):current);
  resolved.set(current,result);for(const k of path)resolved.set(k,result);return result;
 }
 const groups=new Map();
 rows.forEach((m,i)=>{const key=root(nodes[i]);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(m);});
 return [...groups].map(([key,group])=>({key,group}));
}
function groupMessages(messages){return conversationComponents(messages).map(({group})=>group);}
function relatedMessages(anchor,messages){
 const candidates=new Map(messages.filter(m=>m.accountId===anchor.accountId&&!m.draftId).map(m=>[conversationKey(m),m]));candidates.set(conversationKey(anchor),anchor);
 return (groupMessages([...candidates.values()]).find(g=>g.some(m=>conversationKey(m)===conversationKey(anchor)))||[anchor]).sort((a,b)=>(Date.parse(b.date)||0)-(Date.parse(a.date)||0)||conversationKey(a).localeCompare(conversationKey(b)));
}
function threadKey(group){return conversationComponents(group)[0]?.key;}
// Build a forest from actual reply headers; ambiguous copies and cycles are not guessed.
function conversationHierarchy(group){
 const byId=new Map(),parent=new Map(),keys=new Map(group.map(m=>[conversationKey(m),m]));
 for(const m of group){const mid=headerIds(m.messageId)[0];if(!mid)continue;const k=JSON.stringify([m.accountId,mid]);if(!byId.has(k))byId.set(k,{count:0,only:null,folders:new Map()});const entry=byId.get(k);entry.count++;entry.only=m;entry.folders.set(m.folder,entry.folders.has(m.folder)?null:m);}
 for(const m of group){if(forwardRoot(m))continue;const key=conversationKey(m),own=headerIds(m.messageId)[0],refs=[...headerIds(m.inReplyTo).reverse(),...headerIds(m.references).reverse()];
  for(const mid of refs){if(mid===own)continue;const candidates=byId.get(JSON.stringify([m.accountId,mid])),target=candidates?.folders.get(m.folder)||(candidates?.count===1?candidates.only:null);if(target){parent.set(key,conversationKey(target));break;}}
 }
 // Break one edge per cycle, in deterministic input order, with linear traversal.
 const done=new Set();for(const key of keys.keys()){if(done.has(key))continue;const path=new Set();let k=key;while(k&& !done.has(k)&&!path.has(k)){path.add(k);k=parent.get(k);}if(k&&path.has(k))parent.delete(k);for(const x of path)done.add(x);}
 return parent;
}
// Visual depth is capped only for drawing; original parent relationships remain intact.
// Each guide spans a row only while a later visible sibling needs that branch.
function conversationGuides(rows){
 const depths=rows.map(r=>Math.min(4,r.depth)),continues=Array(rows.length).fill(false),next=[];
 for(let i=rows.length-1;i>=0;i--){const d=depths[i];while(next.length&&depths[next.at(-1)]>d)next.pop();continues[i]=d>0&&next.length>0&&depths[next.at(-1)]===d;next.push(i);}
 const active=[];
 return depths.map((d,i)=>{active.length=d;const ancestors=active.slice(1).flatMap((on,j)=>on?[j]:[]);active[d]=continues[i];return {guideAncestors:ancestors,guideContinues:continues[i],guideChildren:depths[i+1]>d,guideLast:i===depths.length-1};});
}
function sameReplySubject(a,b){const normalize=value=>String(value||'').replace(/^(?:\s*re\s*:\s*)+/i,'').trim().toLowerCase();return !!normalize(a)&&normalize(a)===normalize(b);}
function conversationRows(messages,enabled,expanded,forceExpanded=false,visible=messages){
 if(!enabled)return visible.map(m=>({m,count:1,first:true,key:conversationKey(m),depth:0,unread:!!m.unread}));
 const match=new Set(visible.map(conversationKey));
 return conversationComponents(messages).flatMap(({key,group})=>{
  const shown=group.filter(m=>match.has(conversationKey(m)));if(!shown.length)return [];
  const shownByKey=new Map(shown.map(m=>[conversationKey(m),m]));
  const closed=!forceExpanded&&!expanded.has(key),parents=conversationHierarchy(group),children=new Map(),roots=[];
  // Filtered ancestors are not displayed, but nearest visible parents still link replies.
  const nearest=new Map();function visibleParent(k){const path=[];while(k&&!match.has(k)&&!nearest.has(k)){path.push(k);k=parents.get(k);}const found=k&&(match.has(k)?k:nearest.get(k));for(const x of path)nearest.set(x,found);return found;}
  for(const m of shown){const p=visibleParent(parents.get(conversationKey(m)));if(!p)roots.push(m);else{if(!children.has(p))children.set(p,[]);children.get(p).push(m);}}
  const compare=(a,b)=>(Date.parse(a.date)||0)-(Date.parse(b.date)||0)||conversationKey(a).localeCompare(conversationKey(b));
  roots.sort(compare);for(const list of children.values())list.sort(compare);
  const ordered=[],stack=roots.slice().reverse().map(m=>({m,depth:0}));while(stack.length){const entry=stack.pop();ordered.push(entry);const kids=children.get(conversationKey(entry.m))||[];for(let i=kids.length-1;i>=0;i--)stack.push({m:kids[i],depth:entry.depth+1});}
  const display=closed?ordered.slice(0,1):ordered,decorations=conversationGuides(display),groupUnread=group.some(m=>m.unread);
  return display.map((entry,i)=>{const p=visibleParent(parents.get(conversationKey(entry.m))),parentMessage=p&&shownByKey.get(p);return {...entry,...decorations[i],repeatSubject:!!(parentMessage&&sameReplySubject(parentMessage.subject,entry.m.subject)&&String(entry.m.preview||'').trim()),count:group.length,first:i===0,key,closed,visibleCount:shown.length,unread:closed?groupUnread:!!entry.m.unread};});
 });
}
// Fold only conventional quote blocks/explicit original-message separators, never
// discard content or guess that similar body text is a duplicate.
function splitPlainQuotes(value){
 const lines=String(value||'').split('\n'),parts=[];let original=false;
 for(const line of lines){if(/^\s*-{2,}\s*(?:Original Message|Forwarded message)\s*-{2,}\s*$/i.test(line))original=true;const quoted=original||/^\s*>/.test(line);const last=parts.at(-1);if(last&&last.quoted===quoted)last.lines.push(line);else parts.push({quoted,lines:[line]});}
 return parts.map(({quoted,lines})=>({quoted,text:lines.join('\n')}));
}
if(typeof module!=='undefined')module.exports={headerIds,conversationIds,groupMessages,relatedMessages,conversationHierarchy,conversationRows,conversationGuides,sameReplySubject,threadKey,splitPlainQuotes};
