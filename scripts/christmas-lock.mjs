// Builds the password-locked page at /christmas from private/christmas/index.html (gitignored).
// This repo is public and GitHub Pages has no server, so the page ships as AES-256-GCM
// ciphertext and the browser decrypts it with the password (same idea as golf-lock.mjs).
//
// One source, two views, two passwords:
//   family view = the source with every admin block removed, encrypted with the family password
//   admin view  = the whole source, encrypted with the admin password
// Admin-only blocks in the source:   <!--admin--> ... <!--/admin-->   (markup)
//                                    /*admin*/ ... /*/admin*/         (script and style)
// Tripwire: a source line <!--never-in-family: word|word|...--> (kept inside an admin block)
// lists words that must not survive in the family view. The build stops if one does.
// __PHOTO__ in the source is replaced with private/christmas/photo.jpg, inlined, so the
// photo ships inside the ciphertext too.
//
// Usage: npm run christmas:lock        (asks for both passwords; they are never written to disk)
//        CHRISTMAS_FAMILY_PW=... CHRISTMAS_ADMIN_PW=... npm run christmas:lock
// Writes public/christmas/index.html and docs/christmas/index.html. Commit both and push main.
import { webcrypto } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const SRC = resolve(root, 'private/christmas/index.html')
const PHOTO = resolve(root, 'private/christmas/photo.jpg')
const OUTS = ['public/christmas/index.html', 'docs/christmas/index.html'].map((p) => resolve(root, p))
const ITERATIONS = 600000
const MIN_LENGTH = 12

function askHidden(question) {
  return new Promise((done, fail) => {
    const { stdin, stdout } = process
    stdout.write(question)
    stdin.setRawMode(true)
    stdin.resume()
    stdin.setEncoding('utf8')
    let value = ''
    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n') {
          stdin.setRawMode(false)
          stdin.pause()
          stdin.off('data', onData)
          stdout.write('\n')
          return done(value)
        }
        if (ch === '\u0003') {
          stdin.setRawMode(false)
          stdout.write('\n')
          return fail(new Error('Cancelled.'))
        }
        if (ch === '\u007f' || ch === '\b') value = value.slice(0, -1)
        else value += ch
      }
    }
    stdin.on('data', onData)
  })
}

async function password(envName, label) {
  if (process.env[envName]) return process.env[envName]
  if (!process.stdin.isTTY) throw new Error(`Set ${envName} or run this in a terminal.`)
  const first = await askHidden(`${label} password: `)
  const second = await askHidden('Type it again: ')
  if (first !== second) throw new Error('Those two did not match. Nothing was written.')
  return first
}

const b64 = (bytes) => Buffer.from(bytes).toString('base64')

async function encrypt(html, pw) {
  const { subtle } = webcrypto
  const salt = webcrypto.getRandomValues(new Uint8Array(16))
  const iv = webcrypto.getRandomValues(new Uint8Array(12))
  const material = await subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveKey'])
  const key = await subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: ITERATIONS, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt'],
  )
  const cipher = await subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(html))
  return { s: b64(salt), i: b64(iv), c: b64(new Uint8Array(cipher)), n: ITERATIONS }
}

function familyView(source) {
  const tripwire = source.match(/<!--never-in-family:\s*([^>]*?)-->/)
  const html = source
    .replace(/<!--admin-->[\s\S]*?<!--\/admin-->/g, '')
    .replace(/\/\*admin\*\/[\s\S]*?\/\*\/admin\*\//g, '')
  if (/<!--\/?admin-->|\/\*\/?admin\*\//.test(html)) throw new Error('Unbalanced admin markers in the source. Nothing was written.')
  if (tripwire) {
    const text = html.replace(/data:image\/[a-z]+;base64,[A-Za-z0-9+/=]+/g, '').toLowerCase()
    const hits = tripwire[1].split('|').map((w) => w.trim()).filter((w) => w && text.includes(w.toLowerCase()))
    if (hits.length) throw new Error(`The family view still contains: ${hits.join(', ')}. Nothing was written.`)
  }
  return html
}

const lockPage = (payloads) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>Christmas in Spokane</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,500;1,500&amp;family=Jost:wght@400;500;600&amp;display=swap">
<style>
*{box-sizing:border-box}
html,body{min-height:100%}
body{margin:0;font:22px/1.45 Jost,system-ui,-apple-system,sans-serif;background:#6b1420;color:#fbf6ec;padding:14px;display:flex}
main{flex:1;border:1px solid rgba(227,196,142,.55);padding:clamp(28px,7vw,64px) clamp(18px,6vw,56px);display:flex;flex-direction:column;align-items:center;text-align:center}
.eyebrow{font-size:17px;font-weight:500;letter-spacing:.34em;text-transform:uppercase;color:#e3c48e;margin:0 0 12px}
h1{font-family:"Cormorant Garamond",Georgia,serif;font-style:italic;font-weight:500;font-size:clamp(56px,15vw,96px);line-height:1.02;margin:0}
h1 i{color:#e3c48e}
.rule{display:flex;align-items:center;justify-content:center;gap:18px;margin:24px 0;color:#e3c48e}
.rule::before,.rule::after{content:"";width:74px;height:1px;background:currentColor;opacity:.5}
.rule svg{width:34px;height:34px}
p{margin:0 0 8px}
form{display:flex;flex-direction:column;gap:14px;width:100%;max-width:440px;margin-top:14px;text-align:left}
label{font-size:22px;font-weight:500}
input[type=password]{font:inherit;font-size:24px;min-height:68px;width:100%;border:2px solid #e3c48e;border-radius:14px;padding:0 18px;background:#fbf6ec;color:#1f3329}
.keep{display:flex;align-items:center;gap:12px;min-height:48px;font-size:20px;font-weight:400}
.keep input{width:26px;height:26px;accent-color:#e3c48e;flex:0 0 auto}
button{font:inherit;font-size:24px;font-weight:600;min-height:72px;background:#e3c48e;color:#4a0c15;border:0;border-radius:14px;cursor:pointer}
button:focus-visible,input:focus-visible{outline:4px solid #fbf6ec;outline-offset:3px}
#msg{font-size:20px;font-weight:500;min-height:1.45em}
</style>
</head>
<body>
<main>
<p class="eyebrow">Christmas 2026</p>
<h1>Christmas <i>in</i> Spokane</h1>
<div class="rule"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M3 2.5 8.2 7h7.6L21 2.5V13a9 9 0 0 1-18 0Z"/><circle cx="8.6" cy="13" r="1.25" fill="#6b1420"/><circle cx="15.4" cy="13" r="1.25" fill="#6b1420"/></svg></div>
<p>This page is for family. Type the password to open it.</p>
<form id="f">
<label for="pw">Password</label>
<input id="pw" type="password" autocomplete="current-password" autocapitalize="none" autocorrect="off" spellcheck="false" required>
<label class="keep"><input id="keep" type="checkbox" checked>Remember me on this device</label>
<button type="submit">Open</button>
<div id="msg" role="alert"></div>
</form>
</main>
<script>
(function(){
var P=${JSON.stringify(payloads)},K='christmas-spokane-password';
function bytes(s){var x=atob(s),a=new Uint8Array(x.length);for(var i=0;i<x.length;i++)a[i]=x.charCodeAt(i);return a;}
async function open1(D,p){
var m=await crypto.subtle.importKey('raw',new TextEncoder().encode(p),'PBKDF2',false,['deriveKey']);
var k=await crypto.subtle.deriveKey({name:'PBKDF2',salt:bytes(D.s),iterations:D.n,hash:'SHA-256'},m,{name:'AES-GCM',length:256},false,['decrypt']);
return new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes(D.i)},k,bytes(D.c)));
}
async function unlock(p){p=p.trim();var last;for(var j=0;j<P.length;j++){try{return await open1(P[j],p);}catch(e){last=e;}}throw last;}
function show(html){document.open();document.write(html);document.close();}
var f=document.getElementById('f'),pw=document.getElementById('pw'),msg=document.getElementById('msg'),keep=document.getElementById('keep');
function saved(){try{return localStorage.getItem(K);}catch(e){return null;}}
f.addEventListener('submit',function(e){
e.preventDefault();msg.textContent='Opening...';
unlock(pw.value).then(function(html){
try{if(keep.checked)localStorage.setItem(K,pw.value.trim());else localStorage.removeItem(K);}catch(e){}
show(html);
},function(){msg.textContent='That password did not work. Try again.';pw.select();});
});
var s=saved();
if(s){msg.textContent='Opening...';unlock(s).then(show,function(){try{localStorage.removeItem(K);}catch(e){}msg.textContent='';});}
})();
</script>
</body>
</html>
`

try {
  let source = await readFile(SRC, 'utf8')
  if (source.includes('__PHOTO__')) {
    if (!existsSync(PHOTO)) throw new Error(`Missing ${PHOTO}. Nothing was written.`)
    source = source.replaceAll('__PHOTO__', `data:image/jpeg;base64,${readFileSync(PHOTO).toString('base64')}`)
  }
  const family = familyView(source)
  const familyPw = (await password('CHRISTMAS_FAMILY_PW', 'Family')).trim()
  const adminPw = (await password('CHRISTMAS_ADMIN_PW', 'Admin')).trim()
  for (const pw of [familyPw, adminPw]) if (pw.length < MIN_LENGTH) throw new Error(`Use at least ${MIN_LENGTH} characters for each password. Nothing was written.`)
  if (familyPw === adminPw) throw new Error('The two passwords must be different. Nothing was written.')
  const page = lockPage([await encrypt(family, familyPw), await encrypt(source, adminPw)])
  for (const out of OUTS) {
    await mkdir(dirname(out), { recursive: true })
    await writeFile(out, page)
    console.log(`Locked page written to ${out}`)
  }
} catch (err) {
  console.error(err.message)
  process.exit(1)
}
