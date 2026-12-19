'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {isTrashMessage,trashSelectionKind}=require('../app/multi-account.js');
const {mailActionFeedback}=require('../app/selection.js');
const folders={a:[{path:'Deleted Items',specialUse:'\\Trash'}],b:[{path:'INBOX.Trash',specialUse:'\\Trash'}]};
const a={accountId:'a',folder:'Deleted Items'},b={accountId:'b',folder:'INBOX.Trash'},c={accountId:'b',folder:'Deleted Items'};
const inTrash=m=>isTrashMessage(m,folders[m.accountId]);
test('Trash actions resolve the actual account-specific special-use folder',()=>{
 assert.equal(inTrash(a),true);assert.equal(inTrash(b),true);assert.equal(inTrash(c),false);
 assert.equal(isTrashMessage(a,undefined),false);
 assert.equal(trashSelectionKind([a,b],inTrash),'trash');assert.equal(trashSelectionKind([a,c],inTrash),'mixed');assert.equal(trashSelectionKind([c],inTrash),'normal');
});
test('Restore and permanent deletion report distinct results and partial failure',()=>{
 assert.equal(mailActionFeedback('restoreDeleted',2),'2 Emails Restored');
 assert.equal(mailActionFeedback('permanentDelete',1),'1 Email Permanently Deleted');
 assert.match(mailActionFeedback('restoreDeleted',1,1),/1 Email Failed/);
});
test('Trash actions require confirmation, preserve account routing, and do not create undo notices',()=>{
 const ui=fs.readFileSync('app/ui.js','utf8'),native=fs.readFileSync('src-tauri/src/main.rs','utf8');
 assert.match(ui,/action==='permanentDelete'&&\(!inTrash\(m\)\|\|!confirmPermanent\(1\)\)/);
 assert.match(ui,/kind!=='trash'\|\|!confirmPermanent\(items.length\)/);
 assert.match(ui,/kind==='mixed'.*Select Trash or non-Trash emails separately/);
 assert.match(ui,/if\(action==='trash'\)\{recordDeleted\(result.undo/);
 assert.match(native,/mail::bulk_trash_actions\(&a,&p,&items,&origins,action\)/);
});
test('Both undo notices share inverse-theme colors and the same shrinking time bar',()=>{
 const css=fs.readFileSync('app/style.css','utf8'),compose=fs.readFileSync('app/composer.js','utf8'),unified=fs.readFileSync('app/unified-mail.js','utf8');
 assert.match(css,/\.undo-notice\{--undo-bg:#29292b;--undo-ink:#f5f5f5/);
 assert.match(css,/html\[data-theme=dark\] \.undo-notice\{--undo-bg:#eeeeef;--undo-ink:#242427/);
 assert.match(css,/\.undo-time-track\{height:3px/);
 assert.match(css,/transform-origin:left;animation:undo-time linear forwards/);
 assert.match(compose,/showUndoNotice\('send','Sending message',seconds,undo\)/);
 assert.match(unified,/showUndoNotice\('delete',/);
});
