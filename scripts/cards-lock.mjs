// Encrypts private/cards/index.html (gitignored; Mom's card collection tracker, photos
// inlined) into public/cards/index.html and docs/cards/index.html (no full build needed).
// This repo is public and GitHub Pages has no server, so the page ships as
// AES-256-GCM ciphertext and the browser decrypts it with the password.
// Usage: npm run cards:lock   (asks for the password; it is never written to disk)
import { webcrypto } from 'node:crypto'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const SRC = resolve(root, 'private/cards/index.html')
const OUTS = ['public/cards/index.html', 'docs/cards/index.html'].map((p) => resolve(root, p))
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
  const first = await askHidden('Password for the cards page: ')
  const second = await askHidden('Type it again: ')
  if (first !== second) throw new Error('Those two did not match. Nothing was written.')
  return first
}

const b64 = (bytes) => Buffer.from(bytes).toString('base64')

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
<title>Mom's card collection</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Alfa+Slab+One&amp;family=Public+Sans:wght@400;700&amp;display=swap">
<style>
body{margin:0;font-family:'Public Sans',system-ui,sans-serif;background:#17382b;color:#f6efdc}
main{max-width:520px;margin:0 auto;padding:40px 20px 48px;display:flex;flex-direction:column;gap:16px}
h1{margin:0;font-family:'Alfa Slab One',Georgia,serif;font-weight:400;font-size:44px;line-height:1.1}
h1 em{font-style:normal;color:#e2b84a}
p{margin:0;font-size:21px;line-height:1.45;color:#cfe0d6}
form{display:flex;flex-direction:column;gap:14px;margin-top:8px}
label{font-size:22px;font-weight:700}
input[type=password]{font:inherit;font-size:24px;min-height:64px;box-sizing:border-box;width:100%;border:3px solid #e2b84a;border-radius:12px;padding:0 16px;background:#f6efdc;color:#1c1a15}
.keep{display:flex;align-items:center;gap:12px;min-height:48px;font-size:20px;font-weight:400}
.keep input{width:26px;height:26px;accent-color:#e2b84a;flex:0 0 auto}
button{font:inherit;font-size:24px;font-weight:700;min-height:68px;background:#e2b84a;color:#1c1a15;border:0;border-radius:12px;cursor:pointer}
button:focus-visible,input:focus-visible{outline:4px solid #fff;outline-offset:3px}
#msg{font-size:20px;font-weight:700;min-height:1.45em}
</style>
</head>
<body>
<main>
<h1>Mom's card <em>collection</em></h1>
<p>This page is private. Type the password to open it.</p>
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
var D=${JSON.stringify(data)},K='cards-password';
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
  const html = await readFile(SRC, 'utf8')
  const password = await readPassword()
  if (password.length < MIN_LENGTH) throw new Error(`Use at least ${MIN_LENGTH} characters. Nothing was written.`)
  const page = lockPage(await encrypt(html, password))
  for (const out of OUTS) {
    await mkdir(dirname(out), { recursive: true })
    await writeFile(out, page)
    console.log(`Locked page written to ${out}`)
  }
} catch (err) {
  console.error(err.message)
  process.exit(1)
}
