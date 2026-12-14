from pathlib import Path
from playwright.sync_api import sync_playwright
import mimetypes, re, os
# Optional development-only preflight; requires Python Playwright and Chromium.
# The packaged application does not use Chromium. No live network or mailbox.
root=Path(__file__).resolve().parents[1]/'app'
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.environ.get('MAILANE_CHROMIUM','/usr/bin/chromium'),headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
 page=browser.new_page(viewport={'width':1190,'height':820});errors=[];requests=[]
 page.on('pageerror',lambda e:errors.append(str(e)))
 def route(r):
  u=r.request.url
  if not u.startswith('http://mailane.test/'):
   requests.append(u);r.abort();return
  path=root/(u.split('http://mailane.test/')[1] or 'index.html')
  if path.is_file():r.fulfill(body=path.read_bytes(),content_type=mimetypes.guess_type(path)[0] or 'application/octet-stream')
  elif path.name=='editor.js':r.fulfill(body='',content_type='application/javascript')
  else:r.fulfill(status=404,body='')
 page.route('**/*',route);page.goto('about:blank')
 page.evaluate("Object.defineProperty(window,'localStorage',{value:{getItem:()=>null,setItem:()=>{},removeItem:()=>{}}})")
 html=(root/'index.html').read_text();scripts=re.findall(r'<script src="([^"]+)"></script>',html)
 html=re.sub(r'<script src="[^"]+"></script>','',html);html=html.replace('<link rel="stylesheet" href="style.css">','')
 page.set_content(html);page.add_style_tag(content=(root/'style.css').read_text())
 for name in scripts:
  if (root/name).is_file():page.add_script_tag(content=(root/name).read_text())
 page.wait_for_selector('#welcome:not([hidden])')
 page.add_script_tag(content=(root/'demo.js').read_text())
 page.evaluate('''async()=>{window.__mailaneSmoke=true;vaultState.unlocked=true;accounts=[{id:'demo',label:'Demo',email:'demo@example.invalid'}];await switchAccount('demo');}''')
 assert page.locator('.message').count()==8
 # Exercise computed styles on real read/unread rows, not just class names.
 for theme in ['light','dark']:
  page.evaluate('(p)=>setPref(p)',{'theme':theme})
  status=page.evaluate("""()=>{const inspect=e=>({sender:getComputedStyle(e.querySelector('.sender')).fontWeight,subject:getComputedStyle(e.querySelector('.subject')).fontWeight,dot:!!e.querySelector('.dot')});return {read:inspect(document.querySelector('.message:not(.unread)')),unread:inspect(document.querySelector('.message.unread'))};}""")
  assert status['read']=={'sender':'400','subject':'400','dot':False},status
  assert status['unread']=={'sender':'700','subject':'600','dot':True},status
 page.evaluate("setPref({theme:'light'})")
 page.locator('.message').first.click();page.wait_for_selector('.reader-body')
 assert page.evaluate("""()=>{const e=document.querySelector('.message.selected');return e&&!e.classList.contains('unread')&&!e.querySelector('.dot')&&getComputedStyle(e.querySelector('.sender')).fontWeight==='400'&&getComputedStyle(e.querySelector('.subject')).fontWeight==='400';}""")
 result=page.evaluate('''()=>{selected={...selected,from:'notice@example.invalid',address:'notice@example.invalid',html:'<table width="100%" cellpadding="2" cellspacing="0" style="border-collapse:collapse"><tr><td bgcolor="#00aa55" colspan="2" style="padding:3px;line-height:1.2;border:1px solid #aaa">Report</td></tr><tr><td width="40%">Start time</td><td>10:00 AM</td></tr></table><div style="position:fixed;background-image:url(https://example.invalid/track);width:999999px" onclick="throw 1">Safe</div><img src="https://example.invalid/track.png">'};reader();const t=document.querySelector('.mail-html-content table'),c=t.querySelector('td'),b=document.querySelector('.mail-html-content > div');return {width:t.getBoundingClientRect().width,body:document.querySelector('.mail-html-content').getBoundingClientRect().width,padding:getComputedStyle(c).paddingTop,border:c.style.borderTopStyle,unsafe:b.getAttribute('style'),dup:!!document.querySelector('.reader-person .meta'),img:!!document.querySelector('.rich-mail img'),reply:!!document.querySelector('.reader-body .reply-buttons')};}''')
 print('HTML report:',result);assert abs(result['width']-result['body'])<3 and result['padding']=='3px' and result['border']=='solid' and not result['unsafe'] and result['dup'] and not result['img'] and not result['reply'];assert not requests
 page.locator('.message').nth(2).click(button='right');page.wait_for_selector('.message-context-menu');assert page.locator('.message-context-menu [aria-label="Copy Sender Address"]').count()==1
 page.keyboard.press('ArrowDown');assert page.evaluate("document.activeElement.getAttribute('aria-label')")=='Reply All';page.keyboard.press('Escape');assert page.locator('.message-context-menu').count()==0
 page.locator('.message').nth(2).click(modifiers=['Meta']);assert page.evaluate('bulkKeys.size')==2
 page.locator('.message').nth(2).click(button='right');assert page.locator('.message-context-menu [aria-label="Archive Selected"]').count()==1;page.keyboard.press('Escape');page.keyboard.press('Escape');assert page.evaluate('bulkKeys.size')==0
 assert page.locator('.quick-filter,.reader-direction,.select-all.icon-only').count()==0
 assert page.locator('.select-all').inner_text()=='Select All Loaded'
 page.evaluate("rows[0].attachments=[{name:'report.pdf',size:10}];list()")
 assert page.locator('.attachment-marker').count()==1
 page.evaluate("document.querySelector('#messages').focus()")
 assert page.evaluate("document.activeElement.id==='messages' && getComputedStyle(document.activeElement).outlineStyle==='none'")
 initial=page.locator('#sidebar [data-todo-counter] .folder-count').inner_text()
 page.evaluate("mutate(rows.find(m=>!m.star),'star')")
 assert int(page.locator('#sidebar [data-todo-counter] .folder-count').inner_text())==int(initial)+1
 page.evaluate("mutate(rows[0],'unstar')")
 assert page.locator('#sidebar [data-todo-counter] .folder-count').inner_text()==initial
 page.evaluate("settings('Notifications')")
 assert page.locator('.notification-sound-controls select').count()==1 and page.locator('.notification-play').count()==1
 page.evaluate("document.querySelector('#modal').close()")
 page.locator('.message').first.click()
 for theme in ['light','dark']:
  for width in [1190,900,760]:
   page.set_viewport_size({'width':width,'height':820});page.evaluate('(p)=>setPref(p)',{'theme':theme});
   assert page.locator('.reader-tools [aria-label="Reply"]').count()==1
   r=page.evaluate('''()=>{const a=document.querySelector('#list-actions'),t=document.querySelector('.reader-tools');return {a:a.scrollWidth-a.clientWidth,t:t.scrollWidth-t.clientWidth};}''');assert r['a']<=2 and r['t']<=2,(theme,width,r)
 print('Actual DOM interactions, menus, Todo count, focus, sound controls, theme and widths passed')
 assert not errors,errors
 browser.close()
