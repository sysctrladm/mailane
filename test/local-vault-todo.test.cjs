'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const read=p=>fs.readFileSync(p,'utf8');
test('Todo follows the separator and precedes visible custom folders and Manage Folders',()=>{
 const ui=read('app/ui.js'),rail=ui.slice(ui.indexOf('function rail()'),ui.indexOf('function accountMenu()'));
 const steps=['side.append(separator)','side.append(todoButton)','customFolders(folders).filter','side.append(button(\'Manage Folders\''];
 const positions=steps.map(s=>rail.indexOf(s));assert.ok(positions.every((p,i)=>p>=0&&(!i||p>positions[i-1])),positions);
 assert.match(ui,/function todoItem\(\)\{return \['Todo','todo'/);assert.match(ui,/m.star\?'Remove from Todo':'Add to Todo'/);
});
test('quit preference is persisted and native quit dispatches through confirmation',()=>{
 const ui=read('app/ui.js'),settings=read('app/settings.js'),main=read('src-tauri/src/main.rs');
 assert.match(settings,/setPref\(\{confirm_quit:quit.checked\}\)/);
 assert.match(ui,/if\(!confirm\)\{await perform\(\);return;\}/);
 assert.match(ui,/closeActiveComposer&&!await closeActiveComposer\(\)/);
 assert.match(main,/api.prevent_exit\(\)/);assert.match(main,/app.emit\("mail-quit-requested", confirm\)/);
 assert.match(main,/fn quit_confirmed\(app: tauri::AppHandle\)/);
});
test('folder mutations are attempted once; uncertain outcomes use read-only reconciliation',()=>{
 const mail=read('src-tauri/src/mail.rs');const op=mail.slice(mail.indexOf('pub fn manage_folder('),mail.indexOf('pub fn manage_folder(')+mail.slice(mail.indexOf('pub fn manage_folder(')).indexOf('\n}\n')+3);
 assert.match(op,/s.status\(path, "\(MESSAGES\)"\)/);assert.equal((op.match(/s.delete\(path\)/g)||[]).length,1);
 assert.match(op,/with_session\(a, p, folder_snapshot\)/);assert.match(op,/refresh folders before retrying/);
});
