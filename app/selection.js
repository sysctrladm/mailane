"use strict";
function selectionChange(items,old,anchor,target,range){const result=new Set(old.filter(k=>items.includes(k)));const a=items.indexOf(anchor),b=items.indexOf(target);if(b<0)return [...result];if(range&&a>=0){for(const k of items.slice(Math.min(a,b),Math.max(a,b)+1))result.add(k);}else if(result.has(target))result.delete(target);else result.add(target);return [...result];}
// Native row gestures: a range replaces the prior range, with a stable anchor.
// Command toggles retain explicitly selected hidden replies; Shift only spans visible rows.
function rowSelectionChange(items,old,anchor,target,range){
 const result=new Set(old),a=items.indexOf(anchor),b=items.indexOf(target);
 if(b<0)return {keys:[...result],anchor};
 if(range){const start=a<0?b:a;return {keys:items.slice(Math.min(start,b),Math.max(start,b)+1),anchor:items[start]};}
 if(result.has(target))result.delete(target);else result.add(target);
 return {keys:[...result],anchor:target};
}
// Only count selectable loaded messages in the current filter. Stale IDs
// and duplicates cannot make an incomplete selection appear complete.
function selectionStatus(items,selected,folderTotal=null){
 const loaded=new Set(items),chosen=new Set(selected);let count=0;
 for(const k of loaded)if(chosen.has(k))count++;
 const all=loaded.size>0&&count===loaded.size;
 const total=Number.isSafeInteger(folderTotal)&&folderTotal>=loaded.size?folderTotal:loaded.size;
 return {count,loaded:loaded.size,all,label:all?'Deselect All':'Select All Loaded',counter:count+' of '+total+' Selected',scope:count+' selected of '+loaded.size+' loaded matching emails'+(total>loaded.size?' ('+total+' in folder)':'')};
}
async function applySelected(items,action){const failed=[];let success=0;for(const item of items){try{await action(item);success++;}catch{failed.push(item);}}return {success,failed};}
// Prefer the first surviving message below the active/first removed row, then above.
// Use the original visible ordering; never select a message hidden by a filter.
function nextAfterRemoval(before,remaining,removed){const alive=new Set(remaining),gone=new Set(removed);const index=before.findIndex(k=>gone.has(k));if(index<0)return null;for(let i=index+1;i<before.length;i++)if(alive.has(before[i])&&!gone.has(before[i]))return before[i];for(let i=index-1;i>=0;i--)if(alive.has(before[i])&&!gone.has(before[i]))return before[i];return null;}
// Shared action-specific feedback for individual, bulk and conversation actions.
function mailActionFeedback(action,success,failed=0,cacheSaved=true){
 const verbs={trash:'Moved to Trash',permanentDelete:'Permanently Deleted',restoreDeleted:'Restored',archive:'Archived',read:'Marked as Read',unread:'Marked as Unread',move:'Moved',junk:'Moved to Junk',star:'Added to Todo',unstar:'Removed from Todo'};
 const count=n=>n+' '+(n===1?'Email':'Emails');
 const parts=[];if(success)parts.push(count(success)+' '+(verbs[action]||'Updated'));
 if(failed)parts.push(count(failed)+' Failed; Refresh Before Retrying');
 if(cacheSaved===false)parts.push('Local cache could not be saved. Refresh before retrying.');
 return parts.join(' · ')||'No Emails Changed';
}
if(typeof module!=="undefined")module.exports={selectionChange,rowSelectionChange,selectionStatus,applySelected,nextAfterRemoval,mailActionFeedback};
