// Encrypts private/golf/index.html (gitignored) into public/golf/index.html.
// This repo is public and GitHub Pages has no server, so the page ships as
// AES-256-GCM ciphertext and the browser decrypts it with the password.
// Usage: npm run golf:lock   (asks for the password; it is never written to disk)
//        node scripts/golf-lock.mjs --src <file> --out <file>
import { webcrypto } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const arg = (name, fallback) => {
  const i = process.argv.indexOf(name)
  return i > -1 ? resolve(process.argv[i + 1]) : resolve(root, fallback)
}
const SRC = arg('--src', 'private/golf/index.html')
const OUT = arg('--out', 'public/golf/index.html')
const ITERATIONS = 600000
const MIN_LENGTH = 8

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

async function readPassword() {
  if (!process.stdin.isTTY) {
    let piped = ''
    for await (const chunk of process.stdin) piped += chunk
    return piped.split('\n')[0]
  }
  const first = await askHidden('Password for the golf page: ')
  const second = await askHidden('Type it again: ')
  if (first !== second) throw new Error('Those two did not match. Nothing was written.')
  return first
}

const b64 = (bytes) => Buffer.from(bytes).toString('base64')

// Photos live beside the source in photos/<slug>.(jpg|jpeg|png|heic|webp). They are
// shrunk with macOS `sips` and inlined, so they ship inside the ciphertext too.
function photoData(slug, maxPx) {
  for (const ext of ['jpg', 'jpeg', 'png', 'heic', 'webp']) {
    const file = resolve(dirname(SRC), 'photos', `${slug}.${ext}`)
    if (!existsSync(file)) continue
    const out = resolve(mkdtempSync(resolve(tmpdir(), 'golf-')), 'photo.jpg')
    execFileSync('sips', ['-Z', String(maxPx), '-s', 'format', 'jpeg', '-s', 'formatOptions', '60', file, '--out', out], { stdio: 'ignore' })
    return `data:image/jpeg;base64,${readFileSync(out).toString('base64')}`
  }
  return null
}

// <!--photo:slug:hero:Alt-->fallback<!--/photo-->  large photo, or the fallback markup
// <!--photo:slug:thumb:Alt-->                      small square photo, or nothing
// <!--photo:slug:src-->                            just the image data, for use inside src=""
function withPhotos(html) {
  let used = 0
  const out = html
    .replace(/<!--photo:([a-z-]+):hero:([^>]*?)-->([\s\S]*?)<!--\/photo-->/g, (all, slug, alt, fallback) => {
      const data = photoData(slug, 900)
      if (!data) return fallback
      used++
      return `<img src="${data}" alt="${alt}" style="width:100%;aspect-ratio:2/1;object-fit:cover;display:block;border-radius:18px">`
    })
    .replace(/<!--photo:([a-z-]+):thumb:([^>]*?)-->/g, (all, slug, alt) => {
      const data = photoData(slug, 360)
      if (!data) return ''
      used++
      return `<img src="${data}" alt="${alt}" style="width:76px;height:76px;object-fit:cover;flex:0 0 auto;border-radius:14px">`
    })
    .replace(/<!--photo:([a-z-]+):src-->/g, (all, slug) => {
      const data = photoData(slug, 1100)
      if (data) used++
      return data || ''
    })
  return { html: out, used }
}

async function encrypt(html, password) {
  const { subtle } = webcrypto
  const salt = webcrypto.getRandomValues(new Uint8Array(16))
  const iv = webcrypto.getRandomValues(new Uint8Array(12))
  const material = await subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey'])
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

const lockPage = (data) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>Dad's Golf Log</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Atkinson+Hyperlegible:wght@400;700&amp;display=swap">
<style>
body{margin:0;font-family:'Atkinson Hyperlegible',Verdana,sans-serif;background:#FFFFFF;color:#14201A}
main{max-width:520px;margin:0 auto;padding:18px 20px 48px;display:flex;flex-direction:column;gap:16px}
.brand{display:flex;align-items:center;gap:12px;font-size:26px;font-weight:700}
.dot{width:28px;height:28px;border-radius:50%;background:#FFD23F;border:3px solid #14201A;box-sizing:border-box;flex:0 0 auto}
h1{margin:24px 0 0;font-size:40px;line-height:1.1}
p{margin:0;font-size:20px;line-height:1.45;color:#45524A}
form{display:flex;flex-direction:column;gap:14px;margin-top:8px}
label{font-size:22px;font-weight:700}
input[type=password]{font:inherit;font-size:24px;min-height:68px;box-sizing:border-box;width:100%;border:3px solid #14201A;border-radius:18px;padding:0 18px;color:#14201A}
.keep{display:flex;align-items:center;gap:12px;min-height:48px;font-size:20px;font-weight:400}
.keep input{width:26px;height:26px;accent-color:#1C7C3C;flex:0 0 auto}
button{font:inherit;font-size:26px;font-weight:700;min-height:80px;background:#FFD23F;color:#14201A;border:3px solid #14201A;border-radius:18px;cursor:pointer}
button:focus-visible,input:focus-visible{outline:4px solid #1C7C3C;outline-offset:3px}
#msg{font-size:20px;font-weight:700;color:#14201A;min-height:1.45em}
</style>
</head>
<body>
<main>
<div class="brand"><span class="dot" aria-hidden="true"></span>Dad's Golf Log</div>
<h1>This page is private</h1>
<p>Type the password to open it.</p>
<form id="f">
<label for="pw">Password</label>
<input id="pw" type="password" autocomplete="current-password" required>
<label class="keep"><input id="keep" type="checkbox" checked>Remember me on this device</label>
<button type="submit">Open</button>
<div id="msg" role="alert"></div>
</form>
</main>
<script>
(function(){
var D=${JSON.stringify(data)},K='golf-log-password';
function bytes(s){var x=atob(s),a=new Uint8Array(x.length);for(var i=0;i<x.length;i++)a[i]=x.charCodeAt(i);return a;}
async function unlock(p){
var m=await crypto.subtle.importKey('raw',new TextEncoder().encode(p),'PBKDF2',false,['deriveKey']);
var k=await crypto.subtle.deriveKey({name:'PBKDF2',salt:bytes(D.s),iterations:D.n,hash:'SHA-256'},m,{name:'AES-GCM',length:256},false,['decrypt']);
return new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes(D.i)},k,bytes(D.c)));
}
function show(html){document.open();document.write(html);document.close();}
var f=document.getElementById('f'),pw=document.getElementById('pw'),msg=document.getElementById('msg'),keep=document.getElementById('keep');
function saved(){try{return localStorage.getItem(K);}catch(e){return null;}}
f.addEventListener('submit',function(e){
e.preventDefault();msg.textContent='Opening...';
unlock(pw.value).then(function(html){
try{if(keep.checked)localStorage.setItem(K,pw.value);else localStorage.removeItem(K);}catch(e){}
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
  const { html, used } = withPhotos(await readFile(SRC, 'utf8'))
  const password = await readPassword()
  if (password.length < MIN_LENGTH) throw new Error(`Use at least ${MIN_LENGTH} characters. Nothing was written.`)
  const page = lockPage(await encrypt(html, password))
  await mkdir(dirname(OUT), { recursive: true })
  await writeFile(OUT, page)
  console.log(`Locked page written to ${OUT} (${used} photo${used === 1 ? '' : 's'} included)`)
} catch (err) {
  console.error(err.message)
  process.exit(1)
}
