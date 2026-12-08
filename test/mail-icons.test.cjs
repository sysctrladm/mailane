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
 assert.match(paths.mailOpen,/M2\.5 9\.5l9\.5 6\.2 9\.5-6\.2/);
 assert.doesNotMatch(paths.mailOpen,/M7 12\.67V4h10v8\.67/);
 assert.match(source,/readActionIcon\(selected\.unread\)/);
 assert.match(fs.readFileSync('app/conversation-view.js','utf8'),/readActionIcon\(m\.unread\)/);
 assert.match(source,/'Mark as Read','mailOpen','read'/);
 assert.match(source,/'Mark as Unread','mail','unread'/);
});

test('overflow dots have a dedicated high-visibility treatment',()=>{
 const css=fs.readFileSync('app/style.css','utf8');
 assert.equal(paths.more,'M5 12h.01 M12 12h.01 M19 12h.01');
 assert.match(source,/if\(name==='more'\)n.setAttribute\('class','icon-more'\)/);
 assert.match(css,/svg\.icon-more\{stroke-width:3\.2\}/);
 assert.match(css,/#sidebar \.more-folders svg\.icon-more\{color:var\(--ink\)\}/);
});
