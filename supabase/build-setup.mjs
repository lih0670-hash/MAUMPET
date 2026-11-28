import { readFileSync, readdirSync, mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = fileURLToPath(new URL('./', import.meta.url))
const sources = readdirSync(path.join(root, 'migrations')).filter(name => name.endsWith('.sql')).sort()
const header = `-- Generated from migrations and seed. NEW, EMPTY PROJECT ONLY.
-- This file never contains credentials, users or sample personal records.
begin;
do $$ begin
  if to_regclass('public.profiles') is not null or to_regclass('public.pets') is not null
    or to_regclass('public.invites') is not null then
    raise exception 'This database already contains app tables. Apply only missing migrations instead.';
  end if;
end $$;
`
// Remove only standalone top-level transaction delimiters; preserve function bodies.
const withoutTransaction = text => text.replace(/^(?:begin|commit);\s*$/gmi, '')
const body = sources.map(name => `\n-- Source: migrations/${name}\n${withoutTransaction(readFileSync(path.join(root, 'migrations', name), 'utf8'))}`).join('\n')
const seed = readFileSync(path.join(root, 'seed.sql'), 'utf8')
mkdirSync(path.join(root, 'setup'), { recursive: true })
const target = path.join(root, 'setup', '01-new-project.sql')
writeFileSync(target, `${header}${body}\n-- Source: seed.sql\n${seed}\ncommit;\n`)
console.log(`Prepared ${sources.length} migrations + seed for a NEW database: ${target}`)
