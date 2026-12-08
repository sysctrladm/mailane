"use strict";
function selectionChange(items,old,anchor,target,range){const result=new Set(old.filter(k=>items.includes(k)));const a=items.indexOf(anchor),b=items.indexOf(target);if(b<0)return [...result];if(range&&a>=0){for(const k of items.slice(Math.min(a,b),Math.max(a,b)+1))result.add(k);}else if(result.has(target))result.delete(target);else result.add(target);return [...result];}
async function applySelected(items,action){const failed=[];let success=0;for(const item of items){try{await action(item);success++;}catch{failed.push(item);}}return {success,failed};}
if(typeof module!=="undefined")module.exports={selectionChange,applySelected};
