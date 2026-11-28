import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { loadEnv } from 'vite'

const root=fileURLToPath(new URL('../',import.meta.url))
const connected=process.argv.includes('--connected')
const mode=connected ? 'production' : 'demo'
const buildEnv={...process.env,MAUMPET_NATIVE:'1',MAUMPET_ANDROID_CONNECTED:connected ? '1' : '0'}
if (connected) {
  const settings = loadEnv(mode, root, 'VITE_')
  const url = settings.VITE_SUPABASE_URL
  const key = settings.VITE_SUPABASE_PUBLISHABLE_KEY || settings.VITE_SUPABASE_ANON_KEY
  let publicKey = key?.startsWith('sb_publishable_')
  if (!publicKey && key) {
    try {
      publicKey = JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString()).role === 'anon'
    } catch {
      publicKey = false
    }
  }
  if (!url || new URL(url).protocol !== 'https:' || !publicKey) {
    throw new Error('DB 연결 APK에는 HTTPS Supabase 주소와 공개용 키가 필요합니다.')
  }
  const api = settings.VITE_ANDROID_AI_API_URL?.trim()
  if (api && new URL(api).protocol !== 'https:') {
    throw new Error('안드로이드 리포트 API에는 HTTPS 주소가 필요합니다.')
  }
  buildEnv.VITE_AI_API_URL = api?.replace(/\/+$/, '') ?? ''
}
function run(script,args,env=process.env) {
  const result=spawnSync(process.execPath,[script,...args],{cwd:root,stdio:'inherit',env})
  if(result.status!==0)process.exit(result.status ?? 1)
}
run(path.join(root,'node_modules/typescript/bin/tsc'),['--noEmit'])
run(path.join(root,'node_modules/vite/bin/vite.js'),['build','--mode',mode],buildEnv)
const html=readFileSync(path.join(root,'dist-android/index.html'),'utf8')
if(html.includes('registerSW') || existsSync(path.join(root,'dist-android/sw.js')))throw new Error('Native bundle must not register a service worker')
const cap=path.join(root,'node_modules/@capacitor/cli/bin/capacitor')
if(!existsSync(path.join(root,'android')))run(cap,['add','android'])
run(cap,['sync','android'],buildEnv)
console.log(`Android ${connected ? 'connected' : 'demo'} assets are ready.`)
