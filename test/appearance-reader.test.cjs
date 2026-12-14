'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const ui=fs.readFileSync('app/ui.js','utf8'),settings=fs.readFileSync('app/settings.js','utf8'),css=fs.readFileSync('app/style.css','utf8');
const run=(a,b,globals={})=>{const ctx=vm.createContext(globals);vm.runInContext(ui.slice(ui.indexOf(a),ui.indexOf(b)),ctx);return ctx;};
test('appearance choices preserve legacy density, validate font values, and distinguish spacious mode',()=>{
 const ctx=run('function appearanceValues(','function applyAppearance(');const values=p=>JSON.parse(JSON.stringify(ctx.appearanceValues(p)));
 assert.deepEqual(values({compact:true}),{interfaceFont:13,readingFont:14,density:'compact'});
 assert.deepEqual(values({compact:false}),{interfaceFont:13,readingFont:14,density:'comfortable'});
 assert.deepEqual(values({compact:false,spacious:true,interface_font_size:16,reading_font_size:20}),{interfaceFont:16,readingFont:20,density:'spacious'});
 assert.deepEqual(values({interface_font_size:1000,reading_font_size:17}),{interfaceFont:13,readingFont:14,density:'comfortable'});
 assert.match(settings,/interface_font_size:13,reading_font_size:14,compact:true,spacious:false/);
});
test('recipient headers use literal text, omit missing fields and reveal long lists',()=>{
 const node=(tag,cls,text)=>({tag,cls,text,children:[],append(...x){this.children.push(...x);},get childElementCount(){return this.children.length;}});
 const ctx=run('function appendRecipientDetails(','function appearanceValues(',{node,directional:node});const box=node('div');
 ctx.appendRecipientDetails(box,{to:['one@x','two@x','<img src=x onerror=alert(1)>'],cc:['cc@x'],bcc:[]});
 const rows=box.children[0].children;assert.equal(rows.length,2);assert.equal(rows[0].children[0].text,'To:');assert.equal(rows[0].children[1].tag,'details');assert.match(rows[0].children[1].children[1].text,/<img src=x onerror=alert\(1\)>/);assert.equal(rows[1].children[0].text,'Cc:');
 const absent=node('div');ctx.appendRecipientDetails(absent,{});assert.equal(absent.children.length,0);
});
test('search node survives toolbar refresh, and is cleared when the vault locks',()=>{
 const heading=ui.slice(ui.indexOf('function heading()'),ui.indexOf('function filtered()'));assert.match(heading,/if\(!searchInput\?\.isConnected\)/);assert.match(heading,/if\(searchInput.value!==query\)searchInput.value=query/);assert.match(heading,/\$\('title-search'\).append\(search\)/);assert.match(ui,/query='';searchInput=null;navigationHistory=null/);assert.match(css,/#title-search \.global-search\{width:100%;max-width:640px/);
});
test('message selection stays individual; full conversation is only opened explicitly',()=>{
 const open=ui.slice(ui.indexOf('async function openMessage('),ui.indexOf('function openFromList('));assert.doesNotMatch(open,/startConversation\(/);assert.match(ui,/Open in Conversation/);
});
test('reader-first default width and resize preservation',()=>{
 const ctx=run('function panelWidths(','function bottomReader(');assert.equal(ctx.panelWidths(1190,true,true,null).side,180);assert.equal(ctx.panelWidths(1190,true,true,null).list,280);assert.equal(ctx.panelWidths(1190,true,true,330).list,330);assert.equal(ctx.panelWidths(1920,true,true,null).list,380);
});
