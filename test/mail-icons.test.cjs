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
test('read actions use approved envelope check and closed envelope paths',()=>{
 assert.equal(readActionIcon(true),'mailCheck');
 assert.equal(readActionIcon(false),'mail');
 assert.notEqual(paths.mailCheck,paths.mail);
 assert.equal(paths.mailCheck,'M12 19H5A2 2 0 0 1 3 17V6A2 2 0 0 1 5 4H19A2 2 0 0 1 21 6V12 M3 6L12 12L21 6 M15 18L18 21L23 15');

 assert.match(source,/readActionIcon\(selected\.unread\)/);
 assert.match(fs.readFileSync('app/conversation-view.js','utf8'),/readActionIcon\(m\.unread\)/);
 assert.match(source,/'Mark as Read','mailCheck','read'/);
 assert.match(source,/'Mark as Unread','mail','unread'/);
});

test('overflow dots have a dedicated high-visibility treatment',()=>{
 const css=fs.readFileSync('app/style.css','utf8');
 assert.equal(paths.more,'M5 12h.01 M12 12h.01 M19 12h.01');
 assert.match(source,/if\(name==='more'\)n.setAttribute\('class','icon-more'\)/);
 assert.match(css,/svg\.icon-more\{stroke-width:3\.2\}/);
 assert.match(css,/#sidebar \.more-folders svg\.icon-more\{color:var\(--ink\)\}/);
});
