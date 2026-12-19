'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {ALL_ACCOUNTS,summaryFor}=require('../app/multi-account.js');
const ui=fs.readFileSync('app/ui.js','utf8'),css=fs.readFileSync('app/style.css','utf8');
function fixture(account,all=account?[account]:[],counts={}){
 const node=(tag,cls='',text='')=>({tag,cls,text,children:[],attrs:{},dataset:{},get lastChild(){return this.children.at(-1);},insertBefore(n,r){this.children.splice(this.children.indexOf(r),0,n);},classList:{add(){}},append(...children){this.children.push(...children);},replaceChildren(...children){this.children=children;},setAttribute(key,value){this.attrs[key]=value;}});
 const button=(label,ic,click,cls)=>Object.assign(node('button',cls,label),{click});
 const icon=name=>node('svg',name),directional=(tag,cls,text)=>Object.assign(node(tag,cls,text),{dir:'auto'});
 let added=0;
 const context=vm.createContext({node,button,icon,directional,current:()=>account,accounts:all,accountId:account?.id,summaries:counts,ALL_ACCOUNTS,summaryFor,scopeSummary:()=>summaryFor(all,counts,account?.id),allAccounts:()=>account?.id===ALL_ACCOUNTS,switchAccount(){},accountForm(){added++;},settings(){}});
 vm.runInContext(ui.slice(ui.indexOf('function accountMenu()'),ui.indexOf("document.addEventListener('click',e=>{if(!e.target.closest('.sync-details-popover")),context);
 const wrap=context.accountMenu();return {trigger:wrap.children[0],menu:wrap.children[1],added:()=>added};
}
test('account selector preserves full literal name and puts independent label before fixed icon',()=>{
 const label='Mohammad Naeim - Fanap <example> '+ 'long '.repeat(50),{trigger,menu}=fixture({id:'a',label,email:'test@example.invalid'});
 assert.equal(trigger.children[0].cls,'account-trigger-label');assert.equal(trigger.children[0].text,label);assert.equal(trigger.children[0].dir,'auto');assert.equal(trigger.children[1].cls,'down');assert.equal(trigger.title,label);assert.equal(trigger.attrs['aria-label'],'Choose Account: '+label);
 assert.equal(menu.hidden,true);trigger.click();assert.equal(menu.hidden,false);assert.equal(trigger.attrs['aria-expanded'],'true');trigger.click();assert.equal(menu.hidden,true);
});
test('no-account selector retains onboarding action and plus icon',()=>{
 const {trigger,added}=fixture(null);assert.equal(trigger.children[0].text,'Add Account');assert.equal(trigger.children[1].cls,'plus');assert.equal(trigger.attrs['aria-label'],'Add Account');trigger.click();assert.equal(added(),1);
});
test('toolbar bounds selector to 240px, truncates label only and retains centered search',()=>{
 assert.match(css,/#title-actions \.account-wrap\{flex:0 1 auto;min-width:0;max-width:240px\}/);
 assert.match(css,/#title-actions \.account-trigger\{width:100%;max-width:100%;min-width:0;[^}]*flex-direction:row;justify-content:space-between;[^}]*font-size:var\(--ui-font\)/);
 assert.match(css,/\.account-trigger-label\{[^}]*min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap/);
 assert.match(css,/\.account-trigger svg\{flex:0 0 15px\}/);
 assert.match(css,/grid-template-columns:minmax\(0,1fr\) min\(48%,640px\) minmax\(0,1fr\)/);
});

test('All Accounts appears first without duplicating the unread count in the trigger',()=>{
 const accounts=[{id:'a',label:'Alpha',email:'a@example.invalid'},{id:'b',label:'Beta',email:'b@example.invalid'}];
 const {trigger,menu}=fixture({id:ALL_ACCOUNTS,label:'All Accounts'},accounts,{a:{unread:8},b:{unread:7}});
 assert.equal(trigger.children[0].text,'All Accounts');
 assert.equal(trigger.children.length,2);assert.equal(trigger.children[1].cls,'down');
 assert.equal(menu.children[0].dataset.accountId,ALL_ACCOUNTS);
 assert.equal(menu.children[0].children[2].text,'15');
 assert.equal(menu.children[1].children[2].text,'8');
 assert.equal(menu.children[2].children[2].text,'7');
});
