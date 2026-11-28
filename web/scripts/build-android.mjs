import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, mkdirSync, writeFileSync, copyFileSync, readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root=fileURLToPath(new URL('../',import.meta.url))
const connected=process.argv.includes('--connected')
const android=path.join(root,'android')
const tools=path.join(process.env.LOCALAPPDATA ?? '', 'maumpet-android-tools')
const sdk=process.env.ANDROID_HOME || path.join(tools,'sdk')
const javaFolder=existsSync(path.join(tools,'java')) ? readdirSync(path.join(tools,'java'),{withFileTypes:true}).find(entry=>entry.isDirectory())?.name : null
const javaHome=process.env.JAVA_HOME || (javaFolder ? path.join(tools,'java',javaFolder) : '')
const java=path.join(javaHome,'bin',process.platform==='win32' ? 'java.exe' : 'java')
if(!existsSync(java))throw new Error('Java 21이 필요합니다. JAVA_HOME을 설정해 주세요.')
if(!existsSync(path.join(sdk,'platforms/android-36/android.jar')))throw new Error('Android SDK Platform 36이 필요합니다. ANDROID_HOME을 설정해 주세요.')
const env={...process.env,JAVA_HOME:javaHome,ANDROID_HOME:sdk}
function run(command,args,cwd=root) {
  const result=spawnSync(command,args,{cwd,stdio:'inherit',env})
  if(result.error)throw result.error
  if(result.status!==0)process.exit(result.status ?? 1)
}
run(process.execPath,[path.join(root,'scripts/prepare-android.mjs'),...(connected ? ['--connected'] : [])])
const propertyPath=sdk.replaceAll('\\','/').replaceAll(':','\\:').replace(/[^\x20-\x7e]/g,char=>'\\u'+char.charCodeAt(0).toString(16).padStart(4,'0'))
writeFileSync(path.join(android,'local.properties'),`sdk.dir=${propertyPath}\n`)
// Java wrapper를 직접 실행하여 PowerShell 실행 정책이나 PC 설정을 바꾸지 않는다.
run(java,['-classpath',path.join(android,'gradle/wrapper/gradle-wrapper.jar'),'org.gradle.wrapper.GradleWrapperMain','--no-daemon',':app:assembleDebug',':app:lintDebug'],android)
const output=path.join(root,'../android-output')
mkdirSync(output,{recursive:true})
const target=path.join(output,connected ? 'maumpet-connected.apk' : 'maumpet-demo.apk')
copyFileSync(path.join(android,'app/build/outputs/apk/debug/app-debug.apk'),target)
writeFileSync(target+'.sha256',createHash('sha256').update(readFileSync(target)).digest('hex')+'\n')
console.log(`APK: ${target}`)
