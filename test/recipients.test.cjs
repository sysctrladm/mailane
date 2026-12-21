'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {recipientSegments,recipientSegment,recipientAddress,recipientReplacement}=require('../app/recipients.js');
test('recipient token replacement preserves the remaining recipients',()=>{
 const value='"Doe, Jane" <jane@example.com>, al, bob@example.net';
 const part=recipientSegment(value,value.indexOf(' al')+3);
 assert.equal(part.text,' al');
 const result=recipientReplacement(value,part,'alice@example.com');
 assert.equal(result.value,'"Doe, Jane" <jane@example.com>, alice@example.com, bob@example.net');
 assert.equal(result.value.slice(result.caret),', bob@example.net');
 assert.equal(recipientAddress('"Doe, Jane" <Jane@Example.com>'),'jane@example.com');
 assert.equal(recipientSegments(value).length,3);
});
test('accepting a first or final suggestion does not append an invalid separator',()=>{
 assert.deepEqual(recipientReplacement('al',recipientSegment('al',2),'alice@example.com'),{value:'alice@example.com',caret:17});
 const value='one@example.com, al';
 assert.equal(recipientReplacement(value,recipientSegment(value,value.length),'alice@example.com').value,'one@example.com, alice@example.com');
});
