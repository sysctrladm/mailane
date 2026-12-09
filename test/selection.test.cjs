const {test}=require('node:test'),assert=require('node:assert/strict');
const {selectionChange}=require('../app/selection');
const {shortcutMatch,shortcutValid}=require('../app/shortcuts');
test('command-style selection toggles and removes stale IDs',()=>{assert.deepEqual(selectionChange(['a','b','c'],['a','stale'],'a','b',false),['a','b']);assert.deepEqual(selectionChange(['a','b','c'],['a','b'],'a','b',false),['a']);});
test('shift selection works in both directions and stays within displayed rows',()=>{assert.deepEqual(selectionChange(['a','b','c','d'],[],'d','b',true),['b','c','d']);assert.deepEqual(selectionChange(['a','b','c'],[],'missing','c',true),['c']);});
test('delete and forward delete default to trash only in mail context',()=>{for(const code of ['Backspace','Delete']){assert.equal(shortcutMatch({code},{},'mail')[1],'trash');assert.equal(shortcutMatch({code},{},'composer'),undefined);assert.equal(shortcutMatch({code},{shortcuts:{trash:'Meta+Backspace'}},'mail'),undefined);}assert.ok(shortcutValid('Delete','trash'));assert.ok(!shortcutValid('Delete','compose'));assert.equal(shortcutMatch({code:'KeyA',metaKey:true},{},'mail')[1],'selectAll');});

test('bulk actions continue after individual failures and report unsuccessful items',async()=>{const {applySelected}=require('../app/selection');const attempted=[];const r=await applySelected(['a','b','c'],async item=>{attempted.push(item);if(item==='b')throw Error('server unavailable');});assert.deepEqual(attempted,['a','b','c']);assert.deepEqual(r,{success:2,failed:['b']});});

test('after removal open next visible row, or previous at end',()=>{const {nextAfterRemoval}=require('../app/selection');const before=['a','b','c','d','e'];assert.equal(nextAfterRemoval(before,['a','c','d','e'],['b']),'c');assert.equal(nextAfterRemoval(before,['a','b','c','d'],['e']),'d');assert.equal(nextAfterRemoval(before,['a','d','e'],['b','c']),'d');assert.equal(nextAfterRemoval(before,[],before),null);assert.equal(nextAfterRemoval(before,['a','new'],['b','c','d','e']),'a');assert.equal(nextAfterRemoval(before,['new'],['a']),null);});

 test('action feedback distinguishes trash, deletion, archive, flags and partial failures',()=>{const {mailActionFeedback:f}=require('../app/selection');for(const [action,label] of Object.entries({trash:'Moved to Trash',permanentDelete:'Permanently Deleted',archive:'Archived',read:'Marked as Read',unread:'Marked as Unread',move:'Moved',junk:'Moved to Junk',star:'Added to Todo',unstar:'Removed from Todo'})){assert.equal(f(action,1),'1 Email '+label);assert.equal(f(action,5),'5 Emails '+label);}assert.equal(f('trash',2,1),'2 Emails Moved to Trash · 1 Email Failed; Refresh Before Retrying');assert.equal(f('trash',0,2),'2 Emails Failed; Refresh Before Retrying');assert.match(f('archive',1,0,false),/^1 Email Archived · Local cache could not be saved/);});

const {selectionStatus}=require('../app/selection');
test('bulk menu changes to Deselect All only when every loaded matching message is selected',()=>{
 const loaded=['a','b','c'];assert.equal(selectionStatus(loaded,[]).label,'Select All Loaded');
 assert.equal(selectionStatus(loaded,['a','b','stale']).label,'Select All Loaded');
 const full=selectionStatus(loaded,new Set(loaded),784);assert.equal(full.label,'Deselect All');assert.equal(full.counter,'3 of 784 Selected');assert.match(full.scope,/3 loaded matching emails/);
 assert.equal(selectionStatus([...loaded,'d'],loaded,784).label,'Select All Loaded');
});
test('bulk selection counts use the filtered loaded scope when total is unknown',()=>{
 assert.equal(selectionStatus([],['stale']).all,false);
 assert.equal(selectionStatus(['a','a','b'],['a','a','stale']).counter,'1 of 2 Selected');
 assert.equal(selectionStatus(['a','b'],['a','b'],1).counter,'2 of 2 Selected');
 assert.equal(selectionStatus(['a','b'],['a','b'],null).counter,'2 of 2 Selected');
});
