'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync('app/ui.js','utf8');
const paths=vm.runInNewContext(source.slice(source.indexOf('const paths='),source.indexOf('function node('))+';paths');
const readActionIcon=vm.runInNewContext(source.match(/function readActionIcon\([^\n]+/)[0]+';readActionIcon');
test('conversation toolbar uses the threaded list rather than a speech bubble',()=>{
 assert.equal(paths.conversation,'M3 6v10a2 2 0 0 0 2 2h3 M3 12h5 M9 6h12 M12 12h9 M12 18h9');
 assert.match(source,/'Open in Conversation','conversation'/);
});
test('read actions use distinct open and closed envelope paths',()=>{
 assert.equal(readActionIcon(true),'mailOpen');
 assert.equal(readActionIcon(false),'mail');
 assert.notEqual(paths.mailOpen,paths.mail);
 assert.match(paths.mailOpen,/M7 12\.67V4h10v8\.67/);
 assert.match(source,/readActionIcon\(selected\.unread\)/);
 assert.match(fs.readFileSync('app/conversation-view.js','utf8'),/readActionIcon\(m\.unread\)/);
 assert.match(source,/'Mark as Read','mailOpen','read'/);
 assert.match(source,/'Mark as Unread','mail','unread'/);
});
