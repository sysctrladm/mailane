const { randomUUID } = require('node:crypto');
const providers = {
 'gmail.com':['imap.gmail.com','smtp.gmail.com',587], 'googlemail.com':['imap.gmail.com','smtp.gmail.com',587],
 'icloud.com':['imap.mail.me.com','smtp.mail.me.com',587], 'me.com':['imap.mail.me.com','smtp.mail.me.com',587], 'mac.com':['imap.mail.me.com','smtp.mail.me.com',587],
 'yahoo.com':['imap.mail.yahoo.com','smtp.mail.yahoo.com',465], 'fastmail.com':['imap.fastmail.com','smtp.fastmail.com',465]
};
function clean(s,max=200){return typeof s==='string'?s.trim().slice(0,max):'';}
function normalize(input,previous){
 const email=clean(input.email).toLowerCase(); if(!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email))throw Error('Enter a valid email address.');
 const domain=email.split('@')[1]; if(/^(outlook|hotmail|live|msn)\./.test(domain))throw Error('Microsoft personal accounts require OAuth, which is not supported in this build.');
 const host=v=>{v=clean(v);if(!/^[a-zA-Z0-9.-]+$/.test(v))throw Error('Enter a valid mail server hostname.');return v;};
 const port=v=>{v=Number(v);if(!Number.isInteger(v)||v<1||v>65535)throw Error('Enter a valid port.');return v;};
 return {id:previous?.id||randomUUID(),email,label:clean(input.label)||email,displayName:clean(input.displayName),username:clean(input.username)||email,imapHost:host(input.imapHost),imapPort:port(input.imapPort),smtpHost:host(input.smtpHost),smtpPort:port(input.smtpPort),smtpSecure:input.smtpSecure===true};
}
function sameMailbox(a,b){return a.email===b.email&&a.username===b.username&&a.imapHost===b.imapHost&&a.imapPort===b.imapPort;}
function key(m){return JSON.stringify([m.accountId,m.folder,String(m.uidValidity),m.uid]);}
function match(m,q){return [m.from,m.address,m.subject,m.preview,m.body].filter(Boolean).join(' ').toLowerCase().includes(q.trim().toLowerCase());}
function checkRef(m){if(!m||typeof m.accountId!=='string'||typeof m.folder!=='string'||!Number.isSafeInteger(m.uid)||m.uid<1||!/^[0-9]+$/.test(String(m.uidValidity)))throw Error('Invalid message reference.');return m;}
module.exports={normalize,providers,sameMailbox,key,match,checkRef};
