'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const settingsSource=fs.readFileSync('app/settings.js','utf8'),diagnosticsSource=fs.readFileSync('app/diagnostics.js','utf8'),css=fs.readFileSync('app/style.css','utf8');
function element(tag,cls='',text=''){
 return {tag,cls,text,children:[],listeners:{},append(...children){this.children.push(...children);},addEventListener(type,fn){this.listeners[type]=fn;}};
}
function flatten(el){return [el,...el.children.flatMap(flatten)];}
function aboutFixture(openLink){
 const errors=[],root=element('section'),api=openLink?{openLink}:undefined;
 const render=vm.runInNewContext(settingsSource+';aboutSettings',{node:element,api,toast:msg=>errors.push(msg)});
 render(root);return {nodes:flatten(root),errors};
}
test('About uses bundled identity, exact developer credit and neutral website styling',()=>{
 const {nodes}=aboutFixture();
 assert.equal(nodes.find(n=>n.cls==='about-logo').src,'logo.svg');
 assert.equal(nodes.find(n=>n.cls==='about-version').text,'Version 1.0.14');
 assert.ok(nodes.some(n=>n.text==='Mohammad Naeim'));
 assert.equal(nodes.find(n=>n.cls==='about-copyright').text,'© 2026 RootPrompt');
 const website=nodes.find(n=>n.cls==='about-website');assert.equal(website.tag,'a');assert.equal(website.text,'rootprompt.ir');assert.equal(website.href,'https://rootprompt.ir/');
 assert.match(css,/\.about-website,\.about-website:visited,\.about-website:hover,\.about-website:active\{color:var\(--ink\);text-decoration:none;cursor:pointer\}/);
 assert.match(css,/\.about-website:focus-visible\{[^}]*text-decoration:none\}/);
 assert.ok(nodes.some(n=>n.text.includes('No telemetry.')));
});
test('About website uses existing native external-link command, never navigates the app, and reports errors',async()=>{
 const opened=[];let prevented=0;const event={preventDefault(){prevented++;}};
 const good=aboutFixture(async url=>opened.push(url));await good.nodes.find(n=>n.cls==='about-website').listeners.click(event);
 assert.deepEqual(opened,['https://rootprompt.ir/']);assert.equal(prevented,1);assert.deepEqual(good.errors,[]);
 const bad=aboutFixture(async()=>{throw Error('Could not open link');});await bad.nodes.find(n=>n.cls==='about-website').listeners.click(event);
 assert.equal(prevented,2);assert.deepEqual(bad.errors,['Could not open link']);
});
test('Log viewing and folder actions share a compact left-aligned group with wrapping',()=>{
 assert.match(diagnosticsSource,/folderActions\.append\(button\('View Logs',null,\(\)=>openDiagnosticViewer\(refresh\),'outline'\),button\('Open Logs Folder',null,\(\)=>diagnosticInvoke\('open'\),'outline diagnostic-folder'\)\)/);
 assert.match(diagnosticsSource,/overview\.append\(node\('h3','','Application Logs'\),description,folderActions\);c\.append\(overview\)/);
 assert.match(css,/\.diagnostic-folder-actions\{[^}]*justify-content:flex-start;[^}]*flex-wrap:wrap/);
 assert.match(css,/\.diagnostic-log-overview\{[^}]*border-bottom:1px solid var\(--line\)/);
});
