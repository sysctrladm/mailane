const {test}=require('node:test'),assert=require('node:assert/strict');
const {selectionChange}=require('../app/selection');
const {shortcutMatch,shortcutValid}=require('../app/shortcuts');
test('command-style selection toggles and removes stale IDs',()=>{assert.deepEqual(selectionChange(['a','b','c'],['a','stale'],'a','b',false),['a','b']);assert.deepEqual(selectionChange(['a','b','c'],['a','b'],'a','b',false),['a']);});
test('shift selection works in both directions and stays within displayed rows',()=>{assert.deepEqual(selectionChange(['a','b','c','d'],[],'d','b',true),['b','c','d']);assert.deepEqual(selectionChange(['a','b','c'],[],'missing','c',true),['c']);});
test('delete and forward delete default to trash only in mail context',()=>{for(const code of ['Backspace','Delete']){assert.equal(shortcutMatch({code},{},'mail')[1],'trash');assert.equal(shortcutMatch({code},{},'composer'),undefined);assert.equal(shortcutMatch({code},{shortcuts:{trash:'Meta+Backspace'}},'mail'),undefined);}assert.ok(shortcutValid('Delete','trash'));assert.ok(!shortcutValid('Delete','compose'));assert.equal(shortcutMatch({code:'KeyA',metaKey:true},{},'mail')[1],'selectAll');});

test('bulk actions continue after individual failures and report unsuccessful items',async()=>{const {applySelected}=require('../app/selection');const attempted=[];const r=await applySelected(['a','b','c'],async item=>{attempted.push(item);if(item==='b')throw Error('server unavailable');});assert.deepEqual(attempted,['a','b','c']);assert.deepEqual(r,{success:2,failed:['b']});});
