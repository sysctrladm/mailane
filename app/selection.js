"use strict";
function selectionChange(items,old,anchor,target,range){const result=new Set(old.filter(k=>items.includes(k)));const a=items.indexOf(anchor),b=items.indexOf(target);if(b<0)return [...result];if(range&&a>=0){for(const k of items.slice(Math.min(a,b),Math.max(a,b)+1))result.add(k);}else if(result.has(target))result.delete(target);else result.add(target);return [...result];}
async function applySelected(items,action){const failed=[];let success=0;for(const item of items){try{await action(item);success++;}catch{failed.push(item);}}return {success,failed};}
// Prefer the first surviving message below the active/first removed row, then above.
// Use the original visible ordering; never select a message hidden by a filter.
function nextAfterRemoval(before,remaining,removed){const alive=new Set(remaining),gone=new Set(removed);const index=before.findIndex(k=>gone.has(k));if(index<0)return null;for(let i=index+1;i<before.length;i++)if(alive.has(before[i])&&!gone.has(before[i]))return before[i];for(let i=index-1;i>=0;i--)if(alive.has(before[i])&&!gone.has(before[i]))return before[i];return null;}
// Shared action-specific feedback for individual, bulk and conversation actions.
function mailActionFeedback(action,success,failed=0,cacheSaved=true){
 const verbs={trash:'Moved to Trash',permanentDelete:'Permanently Deleted',archive:'Archived',read:'Marked as Read',unread:'Marked as Unread',move:'Moved',junk:'Moved to Junk',star:'Starred',unstar:'Unstarred'};
 const count=n=>n+' '+(n===1?'Email':'Emails');
 const parts=[];if(success)parts.push(count(success)+' '+(verbs[action]||'Updated'));
 if(failed)parts.push(count(failed)+' Failed; Refresh Before Retrying');
 if(cacheSaved===false)parts.push('Local cache could not be saved. Refresh before retrying.');
 return parts.join(' · ')||'No Emails Changed';
}
if(typeof module!=="undefined")module.exports={selectionChange,applySelected,nextAfterRemoval,mailActionFeedback};
