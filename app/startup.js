'use strict';
// Set the first document colours before the stylesheet or mailbox scripts load.
// Only this non-sensitive appearance preference is available while locked.
(()=>{
 let mode='system';
 try{
  const saved=localStorage.getItem('mailane-gate-theme');
  if(['light','dark','system'].includes(saved))mode=saved;
 }catch{}
 document.documentElement.dataset.theme=mode==='system'?(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'):mode;
})();

// If the UI scripts fail or native initialization stalls, retain the opaque
// locked surface and offer a retry. Never reveal the mailbox as a fallback.
window.setTimeout(()=>{
 const gate=document.getElementById('vault-gate');
 if(!document.body?.classList.contains('starting')||!gate||!gate.hidden)return;
 const message=document.createElement('p'),retry=document.createElement('button');
 message.className='notice';message.textContent='Unable to open Mailane.';message.setAttribute('role','alert');
 retry.className='outline';retry.type='button';retry.textContent='Retry';
 retry.addEventListener('click',()=>location.reload());
 gate.replaceChildren(message,retry);gate.hidden=false;
},8000);
