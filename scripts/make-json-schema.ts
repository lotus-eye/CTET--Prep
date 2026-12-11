/** Regenerates src/schema/pack.schema.json from the Zod schema: npm run schema */
import { writeFileSync } from 'node:fs'
import { z } from 'zod'
import { packHeaderSchema, questionSchema } from '../src/schema/pack.ts'

const full = packHeaderSchema.extend({ questions: z.array(questionSchema).min(1) })
const schema = z.toJSONSchema(full, { unrepresentable: 'any', io: 'input' }) as Record<string, unknown>
schema.title = 'CTET question pack (schema v1)'
writeFileSync('src/schema/pack.schema.json', JSON.stringify(schema, null, 2) + '\n')
console.log('wrote src/schema/pack.schema.json')
