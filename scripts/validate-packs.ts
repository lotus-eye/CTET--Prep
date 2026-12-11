/**
 * Validate CTET pack files before you send or publish them.
 *
 *   npm run validate                 # checks every .json in public/packs (except catalog.json)
 *   npm run validate -- my-pack.json # checks the given files or folders
 *
 * Optional answer-key check: put a file named <pack>.key.json next to a pack, e.g.
 *   { "61": "B", "62": "D" }   (question number from source.qno -> answer letter)
 * and every question with a matching source.qno is compared against it.
 *
 * Exit code 1 if any error is found, so you can use it in CI.
 */
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs'
import { join, basename } from 'node:path'
import { describeIssues, packHeaderSchema, questionSchema } from '../src/schema/pack.ts'

const args = process.argv.slice(2)
const targets = args.length ? args : ['public/packs']

function collect(p: string): string[] {
  if (statSync(p).isDirectory()) {
    return readdirSync(p)
      .filter((f) => f.endsWith('.json') && f !== 'catalog.json' && !f.endsWith('.key.json'))
      .map((f) => join(p, f))
  }
  return [p]
}

const files = targets.flatMap(collect)
let errors = 0
let warnings = 0
const idOwner = new Map<string, string>()
const textOwner = new Map<string, string>()

const err = (file: string, msg: string) => {
  errors++
  console.log(`  ✗ ${msg}`)
  void file
}
const warn = (msg: string) => {
  warnings++
  console.log(`  ! ${msg}`)
}

for (const file of files) {
  console.log(`\n${file}`)
  let raw: unknown
  try {
    raw = JSON.parse(readFileSync(file, 'utf8').replace(/^﻿/, ''))
  } catch (e) {
    err(file, `not valid JSON: ${(e as Error).message}`)
    continue
  }
  const head = packHeaderSchema.safeParse(raw)
  if (!head.success) {
    err(file, `pack header: ${describeIssues(head.error)}`)
    continue
  }
  const pack = head.data
  const keyFile = file.replace(/\.json$/, '.key.json')
  const key: Record<string, string> | null = existsSync(keyFile) ? JSON.parse(readFileSync(keyFile, 'utf8')) : null

  const counts = new Map<string, number>()
  let ok = 0
  pack.questions.forEach((q, i) => {
    const label = `Q${i + 1}${(q as { id?: string })?.id ? ` (${(q as { id: string }).id})` : ''}`
    const r = questionSchema.safeParse(q)
    if (!r.success) return err(file, `${label}: ${describeIssues(r.error)}`)
    const qq = r.data
    if (idOwner.has(qq.id)) return err(file, `${label}: id also used in ${idOwner.get(qq.id)}`)
    idOwner.set(qq.id, basename(file))
    if (qq.passageId && !pack.passages?.[qq.passageId]) err(file, `${label}: passage '${qq.passageId}' not found`)
    const norm = qq.question.toLowerCase().replace(/\s+/g, ' ').trim()
    if (textOwner.has(norm)) warn(`${label}: same question text as ${textOwner.get(norm)}`)
    else textOwner.set(norm, `${basename(file)} ${qq.id}`)
    if (qq.explanation.length > 300) warn(`${label}: explanation is ${qq.explanation.length} characters (aim for under 300)`)
    if (Object.keys(qq.options).length !== 4) warn(`${label}: has ${Object.keys(qq.options).length} options (CTET uses 4)`)
    if (key && qq.source?.qno !== undefined) {
      const expected = key[String(qq.source.qno)]
      if (expected && expected !== qq.answer) err(file, `${label}: answer ${qq.answer} but answer key says ${expected}`)
    }
    counts.set(qq.section, (counts.get(qq.section) ?? 0) + 1)
    ok++
  })
  const summary = [...counts.entries()].map(([s, n]) => `${s} ${n}`).join(', ')
  console.log(`  ✓ ${ok}/${pack.questions.length} questions valid · ${pack.packId} v${pack.version} · ${summary}`)
}

console.log(`\n${files.length} file(s), ${errors} error(s), ${warnings} warning(s)`)
process.exit(errors ? 1 : 0)
