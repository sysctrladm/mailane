"""Optional real-DOM preflight using a fake encrypted-store/IMAP/SMTP bridge."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import mimetypes
import os

root = Path(__file__).resolve().parents[1] / 'app'
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=os.environ.get('MAILANE_CHROMIUM', '/usr/bin/chromium'),
                                headless=True, args=['--no-sandbox', '--disable-dev-shm-usage'])
    page = browser.new_page(viewport={'width': 1190, 'height': 820})
    page.set_default_timeout(7000)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))

    def route(r):
        url = r.request.url
        if url.startswith('http://mailane.test/'):
            path = root / (url.removeprefix('http://mailane.test/') or 'index.html')
            if path.is_file():
                r.fulfill(body=path.read_bytes(), content_type=mimetypes.guess_type(path)[0] or 'application/octet-stream')
                return
        r.abort()

    page.route('**/*', route)
    page.add_init_script(r"""
      window.confirm=()=>true;
      const ids=['a','b'], accounts=ids.map((id,i)=>({id,label:i?'Work':'Personal',email:id+'@example.invalid',signature:'<p>Signature '+id+'</p>',signatureEnabled:true,signatureReplies:true,credentialStorage:'vault'}));
      const folderList=[{path:'INBOX',name:'Inbox'},{path:'Sent Mail',name:'Sent Mail',specialUse:'\\Sent'},{path:'Bin',name:'Bin',specialUse:'\\Trash'},{path:'Archive',name:'Archive',specialUse:'\\Archive'},{path:'Spam',name:'Spam',specialUse:'\\Junk'}];
      const data=ids.flatMap((id,i)=>['INBOX','Sent Mail'].map(folder=>({accountId:id,folder,uid:1,uidValidity:'10',from:'Sender '+id,address:'sender'+id+'@example.invalid',to:[id+'@example.invalid'],subject:folder+' '+id,date:'2026-12-19T0'+(i+1)+':00:00Z',preview:'Preview '+id,body:'Body '+id,mimeVersion:1,headerVersion:2,star:folder==='INBOX',unread:folder==='INBOX',messageId:'<'+id+folder+'@example.invalid>'})));
      const drafts=new Map(), prefs={theme:'light',auto_sync:false,auto_mark_read:false,group_conversations:false,last_account:'a',send_delay:5},calls=[],listeners={};
      let unlocked=true;
      const detail=(id,folder)=>{const rows=data.filter(m=>m.accountId===id&&m.folder===folder);return {rows,total:rows.length,unread:rows.filter(m=>m.unread).length,uidValidity:'10',syncedAt:Math.floor(Date.now()/1000)};};
      const summaries=()=>Object.fromEntries(ids.map(id=>[id,{unread:detail(id,'INBOX').unread,todo:data.filter(m=>m.accountId===id&&m.star).length,todoComplete:true,syncedAt:Math.floor(Date.now()/1000)}]));
      function action(message,op,destination){const m=data.find(m=>m.accountId===message.accountId&&m.folder===message.folder&&m.uid===message.uid&&m.uidValidity===message.uidValidity);if(!m)throw Error('Unknown message');
       if(op==='trash'){const old=m.folder;m.folder='Bin';m.uid=11;return {cacheSaved:true,undo:{message:{accountId:m.accountId,folder:m.folder,uid:m.uid,uidValidity:m.uidValidity},destination:old,originalValidity:'10'}};}
       if(op==='restoreTrash'){m.folder=destination;m.uid=1;}
       if(op==='read'||op==='unread')m.unread=op==='unread';
       if(op==='star'||op==='unstar')m.star=op==='star';
       return {cacheSaved:true};}
      window.fixture={calls,listeners,drafts,data,prefs,lock:()=>{unlocked=false;listeners['mail-vault-changed']({payload:{unlocked:false}});}};
      window.__TAURI__={event:{listen:async(n,fn)=>{listeners[n]=fn;return ()=>{};}},core:{invoke:async(cmd,{op,data:d={}}={})=>{
       if(cmd==='vault_request')return {exists:true,unlocked,touchAvailable:true,touchEnabled:true};
       if(cmd==='diagnostics_request')return {};
       if(cmd==='smoke_mode')return false;
       if(cmd!=='mail_request')throw Error(cmd);
       calls.push([op,structuredClone(d)]);
       if(d.id==='@all'||d.accountId==='@all'||d.message?.accountId==='@all')throw Error('Synthetic account crossed bridge');
       switch(op){
        case 'state':return {accounts,prefs,summaries:summaries()};
        case 'prefs':Object.assign(prefs,d);return prefs;
        case 'recipientSearch':return [{name:'Recipient Name',email:'recipient@example.invalid'}].filter(x=>x.email.includes(d.query));
        case 'recipientClear':return true;
        case 'syncSummary':return summaries();
        case 'cachedFolders':case 'folders':return folderList;
        case 'cache':case 'sync':return structuredClone(detail(d.id,d.folder));
        case 'page':return {...structuredClone(detail(d.id,d.folder)),nextCursor:0};
        case 'read':return structuredClone(data.find(m=>m.accountId===d.accountId&&m.folder===d.folder&&m.uid===d.uid));
        case 'action':return action(d.message,d.action,d.destination);
        case 'bulkAction':{const undo=d.messages.map(m=>action(m,d.action,d.destination).undo).filter(Boolean);return {failed:[],cacheSaved:true,undo};}
        case 'starredCache':case 'starredPage':{const rows=data.filter(m=>m.accountId===d.id&&m.star);return op==='starredCache'?structuredClone(rows):{rows:structuredClone(rows),cursors:[],failedFolders:0};}
        case 'draftSave':drafts.set(d.draftId,structuredClone(d));return {};
        case 'draftList':return [...drafts.values()].filter(x=>x.accountId===d.accountId);
        case 'draftGet':return drafts.get(d.draftId);
        case 'draftDelete':drafts.delete(d.draftId);return {};
        case 'deliverySummary':return {};
        case 'send':return {accepted:['recipient@example.invalid'],rejected:[],deliveryRecorded:true};
        case 'ackNew':return {};
        default:throw Error('Unknown mock operation '+op);
       }
      }}};
    """)
    page.goto('http://mailane.test/')
    page.wait_for_function("accountId==='a' && rows.length===1 && !busy")
    assert page.locator('#rail .rail-lock svg').evaluate("e=>getComputedStyle(e).width") == '20px'
    page.locator('.account-trigger').click()
    assert page.locator('[data-account-id="@all"] .folder-count').inner_text() == '2'
    page.get_by_role('button', name='Switch to All Accounts', exact=True).click()
    page.wait_for_function("accountId==='@all' && rows.length===2 && !busy")
    assert page.evaluate("new Set(rows.map(id)).size===2 && fixture.prefs.last_account==='@all'")
    assert page.locator('#sidebar [data-todo-counter] .folder-count').inner_text() == '2'
    assert page.locator('.message').count() == 2
    page.get_by_role('button', name='Sent', exact=True).last.click()
    page.wait_for_function("view==='sent' && rows.length===2 && !busy")
    assert page.evaluate("rows.every(m=>m.folder==='Sent Mail')")
    page.get_by_role('button', name='Todo', exact=True).last.click()
    page.wait_for_function("view==='starred' && rows.length===2 && !busy")
    page.get_by_role('button', name='Inbox', exact=True).last.click()
    page.wait_for_function("view==='inbox' && rows.length===2 && !busy")
    page.locator('#sidebar .compose-button').click()
    sender=page.locator('select[aria-label="Sending Account"]')
    assert sender.input_value()=='a' and not page.locator('.compose-send').is_disabled()
    sender.select_option('b')
    assert 'Signature b' in page.locator('.signature-content').inner_text()
    page.locator('input[name=to]').fill('reci')
    page.locator('.recipient-suggestion').wait_for()
    page.locator('input[name=to]').press('Enter')
    assert page.locator('input[name=to]').input_value()=='recipient@example.invalid'
    page.locator('input[name=subject]').fill('Delay smoke test')
    page.locator('.compose-send').click()
    page.get_by_role('button',name='Undo Send',exact=True).wait_for()
    assert page.evaluate("fixture.drafts.size===1 && !fixture.calls.some(x=>x[0]==='send')")
    page.get_by_role('button',name='Undo Send',exact=True).click()
    page.wait_for_function("!document.querySelector('.compose-send').disabled")
    assert page.evaluate("!fixture.calls.some(x=>x[0]==='send')")
    page.locator('.compose-send').click()
    page.wait_for_function("fixture.calls.some(x=>x[0]==='send')", timeout=9000)
    page.wait_for_function("!document.querySelector('#modal').open")
    assert page.evaluate("fixture.calls.filter(x=>x[0]==='send').length===1 && fixture.calls.find(x=>x[0]==='send')[1].id==='b' && fixture.drafts.size===0")
    page.evaluate("compose(rows.find(m=>m.accountId==='a'),'reply')")
    assert sender.input_value()=='a'
    page.get_by_role('button',name='Discard',exact=True).click()
    page.wait_for_function("!document.querySelector('#modal').open")
    # Both accounts intentionally have the same source UID and UIDVALIDITY.
    page.evaluate("bulkKeys=new Set(rows.map(id));runBulk('trash')")
    page.wait_for_function("!bulkBusy && rows.length===0")
    assert page.evaluate("fixture.calls.filter(x=>x[0]==='bulkAction').length===2 && undoDeletes.length===2")
    page.keyboard.press('Meta+z')
    page.wait_for_function("!bulkBusy && rows.length===2")
    assert page.evaluate("fixture.calls.filter(x=>x[1].action==='restoreTrash').length===2 && undoDeletes.length===0")
    page.evaluate("mutate(rows[0],'trash')")
    page.wait_for_function("!pendingActions.size && rows.length===1")
    page.get_by_role('button',name='Undo Delete',exact=True).click()
    page.wait_for_function("!bulkBusy && rows.length===2")
    # Verify that closing the app's composer during countdown leaves an unsent draft.
    page.locator('#sidebar .compose-button').click()
    sender.select_option('a')
    page.locator('input[name=to]').fill('recipient@example.invalid')
    page.locator('input[name=subject]').fill('Cancel on close')
    page.locator('.compose-send').click()
    page.get_by_role('button',name='Undo Send',exact=True).wait_for()
    page.evaluate('closeActiveComposer()')
    page.wait_for_function("!document.querySelector('#modal').open")
    assert page.evaluate("fixture.drafts.size===1 && fixture.calls.filter(x=>x[0]==='send').length===1")
    assert not errors,errors
    print('Unified scope, mailbox roles, Todo, distinct identities, sender/signature, delay/undo, per-account bulk delete and Cmd+Z passed.')
    browser.close()
