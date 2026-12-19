'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const ui=fs.readFileSync('app/ui.js','utf8');
const defer=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
function install(ctx,start,end){vm.createContext(ctx);vm.runInContext(ui.slice(ui.indexOf(start),ui.indexOf(end)),ctx);return ctx;}
test('older summary results cannot replace newer data or repopulate a locked mailbox',async()=>{
 const a=defer(),b=defer(),c=defer(),queue=[a,b,c];const ctx=install({api:{syncSummary:()=>queue.shift().promise},isDemo:()=>false,vaultState:{unlocked:true},summaryRevision:0,summaries:{},updateTodoCount(){}},'async function refreshSummaries()','function updateCache(');
 const first=ctx.refreshSummaries(),second=ctx.refreshSummaries();b.resolve({newer:true});await second;a.resolve({older:true});await first;assert.deepEqual(ctx.summaries,{newer:true});const third=ctx.refreshSummaries();ctx.vaultState.unlocked=false;ctx.summaries={};c.resolve({private:true});await third;assert.deepEqual(ctx.summaries,{});
});
test('superseded draft open and lock cannot open a stale composer',async()=>{
 const a=defer(),b=defer(),c=defer(),queue=[a,b,c],opened=[];const code=ui.slice(ui.indexOf('async function openMessage('),ui.indexOf('selected=m;selectionAnchor=id(m);',ui.indexOf('async function openMessage(')))+'}';
 const ctx=vm.createContext({api:{draftGet:()=>queue.shift().promise},vaultState:{unlocked:true},accountId:'a',view:'drafts',pendingSend:null,readId:0,conversation:null,conversationDismissedKey:null,clearBulk(){},$:()=>({open:false}),compose:(_,mode,d)=>opened.push(d.id),toast(){}});vm.runInContext(code,ctx);
 const m={accountId:'a',draftId:'draft'};const first=ctx.openMessage(m),second=ctx.openMessage(m);b.resolve({id:'new'});await second;a.resolve({id:'old'});await first;assert.deepEqual(opened,['new']);const third=ctx.openMessage(m);ctx.vaultState.unlocked=false;c.resolve({id:'private'});await third;assert.deepEqual(opened,['new']);
});
test('attachment download does not open the save panel if the vault locks during retrieval',async()=>{
 const a=defer();let saves=0;const ctx=install({api:{attachment:()=>a.promise,saveFile:async()=>{saves++;return true;}},vaultState:{unlocked:true},authoriseMailAccount:async()=>true,toast(){}},'async function downloadAttachment(','function htmlMessage(');
 const btn={},pending=ctx.downloadAttachment({accountId:'a'},{index:0},btn);await Promise.resolve();ctx.vaultState.unlocked=false;a.resolve({name:'file',data:'AA=='});await pending;assert.equal(saves,0);assert.equal(btn.disabled,false);
});
test('native authorisation uses only the lock bit and cannot resurrect an already locked vault',async()=>{
 const a=defer(),calls=[],source=fs.readFileSync('app/accounts.js','utf8');let locks=0;
 const ctx=vm.createContext({api:{vault:op=>{calls.push(op);return a.promise;}},isDemo:()=>false,lockingView:false,vaultState:{unlocked:true,touchEnabled:true},lockMailboxView(){locks++;ctx.lockingView=true;ctx.vaultState.unlocked=false;},toast(){}});vm.runInContext(source.slice(source.indexOf('async function unlockMailVault('),source.indexOf('async function authoriseMailAccount(')),ctx);
 const pending=ctx.unlockMailVault();ctx.lockMailboxView();a.resolve({unlocked:true});assert.equal(await pending,false);assert.equal(ctx.vaultState.unlocked,false);assert.deepEqual(calls,['lockState']);assert.equal(locks,1);
});
test('A-B-A account switching discards the original folder response',async()=>{
 const a=defer(),b=defer(),c=defer(),cached=[a,b,c],calls=[];
 const ctx=install({clearTimeout,allRefreshTimer:null,allFolders:new Map(),allCaches:new Map(),allReadErrors:new Map(),ALL_ACCOUNTS:'@all',prefs:{last_account:'a'},setPref:async()=>true,allAccounts:()=>false,api:{cachedFolders:()=>cached.shift().promise,folders:async id=>{calls.push(id);return [{path:'INBOX',name:'Current'}];}},vaultState:{unlocked:true},accounts:[{id:'a'},{id:'b'}],accountSwitchRevision:0,expandedThreads:new Set(),conversation:null,serverPage:null,clearBulk(){},readId:0,loadId:0,accountId:null,selected:null,folder:'INBOX',view:'inbox',query:'',unreadOnly:false,rows:[],total:0,folderStats:{},busy:false,folders:[],isDemo:()=>false,render(){},rail(){},load:async()=>{}},'async function switchAccount(','async function load(');
 const first=ctx.switchAccount('a'),second=ctx.switchAccount('b'),third=ctx.switchAccount('a');c.resolve([{path:'INBOX',name:'Fresh'}]);await third;b.resolve([{path:'INBOX',name:'B'}]);await second;a.resolve([{path:'INBOX',name:'Old A'}]);await first;assert.equal(ctx.folders[0].name,'Current');assert.deepEqual(calls,['a']);
});
