/**
 * Rebuilds public/packs/catalog.json from the pack files next to it, so publishing
 * a pack is just "put the file in public/packs and push". Runs as part of the build.
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const DIR = 'public/packs'

const packs = readdirSync(DIR)
  .filter((f) => f.endsWith('.json') && f !== 'catalog.json' && !f.endsWith('.key.json'))
  .sort()
  .map((file) => {
    const pack = JSON.parse(readFileSync(join(DIR, file), 'utf8').replace(/^﻿/, ''))
    if (!pack.packId || !pack.version || !Array.isArray(pack.questions)) {
      throw new Error(`${file} is not a question pack. Run "npm run validate" for details.`)
    }
    return {
      packId: pack.packId,
      version: pack.version,
      title: pack.title,
      url: encodeURIComponent(file),
      paper: pack.paper,
      questionCount: pack.questions.length,
      description: pack.description,
      updatedAt: pack.createdAt,
    }
  })

writeFileSync(join(DIR, 'catalog.json'), JSON.stringify({ packs }, null, 2) + '\n')
console.log(`catalog.json lists ${packs.length} pack(s)`)
