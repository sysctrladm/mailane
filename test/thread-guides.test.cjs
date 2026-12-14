'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const css=fs.readFileSync('app/style.css','utf8'),ui=fs.readFileSync('app/ui.js','utf8');
test('conversation decorations are non-interactive and use solid hollow junctions',()=>{
 assert.match(css,/\.thread-guide\{[^}]*pointer-events:none/);
 assert.match(css,/\.thread-guide\.incoming::after\{[^}]*border:1px solid currentColor;[^}]*border-radius:50%/);
 assert.match(css,/\.thread-guide\.incoming::before\{[^}]*inset-block-end:50%/);
 assert.match(css,/\.thread-guide\.incoming\.continues::before\{inset-block-end:0/);
 assert.doesNotMatch(css,/thread-gutter[^{}]*\{[^}]*dotted/);
 assert.match(ui,/el\.setAttribute\('aria-hidden','true'\)/);
 assert.match(ui,/fingerprint=JSON\.stringify\(\[count,first,closed,key,depth,guideAncestors,guideContinues,guideChildren,guideLast,repeatSubject/);
});
test('thread avatar slot stays fixed and subject hiding is scoped to repeated replies',()=>{
 assert.match(css,/\.message-row\.thread-group \.message-leading\{width:28px;height:28px/);
 assert.match(css,/\.message-row\.thread-repeat-subject \.subject-line\{display:none\}/);
 assert.match(css,/\.message-row\.thread-repeat-subject \.preview\{display:block/);
 assert.match(css,/\.message-row\.thread-group\.thread-end\{border-bottom-color:var\(--line\)\}/);
 assert.match(ui,/b\.setAttribute\('aria-label',`\$\{m\.from\}: \$\{m\.subject\}/);
});
