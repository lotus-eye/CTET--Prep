import { z } from 'zod'

/**
 * CTET question-pack format, schema version 1.
 * Keep this file in sync with pack.schema.json (used by editors and the validate script).
 */

export const SCHEMA_VERSION = 1

const optionKey = z.string().regex(/^[A-E]$/, 'option keys must be A, B, C, D or E')
const nonEmpty = z.string().trim().min(1, 'must not be empty')

const optionsSchema = z
  .record(optionKey, nonEmpty)
  .refine((o) => Object.keys(o).length >= 2 && Object.keys(o).length <= 5, {
    message: 'needs 2 to 5 options',
  })

export const questionSchema = z
  .object({
    id: z
      .string()
      .regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/, 'id may use letters, digits, dot, hyphen, underscore'),
    section: z.string().regex(/^[A-Z][A-Z0-9_]{1,11}$/, 'section must be an upper-case code like SCI'),
    kind: z.enum(['content', 'pedagogy']),
    question: nonEmpty,
    options: optionsSchema,
    answer: optionKey,
    explanation: nonEmpty,
    optionNotes: z.record(optionKey, z.string()).optional(),
    topic: z.string().trim().min(1).optional(),
    difficulty: z.number().int().min(1).max(3).optional(),
    source: z
      .object({
        exam: z.string().optional(),
        set: z.string().optional(),
        qno: z.union([z.number(), z.string()]).optional(),
      })
      .optional(),
    tags: z.array(z.string()).optional(),
    image: z
      .string()
      .regex(/^data:image\/(png|jpe?g|webp|gif|svg\+xml);base64,/, 'image must be a base64 data URI')
      .max(200_000, 'image is too large (keep under 150 KB)')
      .optional(),
    passageId: z.string().optional(),
    hi: z
      .object({
        question: z.string().optional(),
        options: z.record(optionKey, z.string()).optional(),
        explanation: z.string().optional(),
      })
      .optional(),
  })
  .superRefine((q, ctx) => {
    if (!(q.answer in q.options)) {
      ctx.addIssue({ code: 'custom', path: ['answer'], message: `answer '${q.answer}' is not one of the options` })
    }
    for (const k of Object.keys(q.optionNotes ?? {})) {
      if (!(k in q.options)) {
        ctx.addIssue({ code: 'custom', path: ['optionNotes', k], message: `note for option '${k}' that does not exist` })
      }
    }
  })

export const passageSchema = z.object({
  title: z.string().optional(),
  text: nonEmpty,
  hi: z.object({ title: z.string().optional(), text: z.string() }).optional(),
})

export const packHeaderSchema = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION, { message: `schemaVersion must be ${SCHEMA_VERSION}` }),
  packId: z.string().regex(/^[a-z0-9][a-z0-9-]{1,79}$/, 'packId: lowercase letters, digits and hyphens'),
  version: z.number().int().min(1),
  title: nonEmpty,
  paper: z.enum(['I', 'II', 'both']),
  source: z.string().min(1),
  exam: z.string().optional(),
  description: z.string().optional(),
  createdAt: z.string().optional(),
  language: z.string().optional(),
  passages: z.record(z.string(), passageSchema).optional(),
  questions: z.array(z.unknown()).min(1, 'pack has no questions'),
})

export type Question = z.infer<typeof questionSchema>
export type Passage = z.infer<typeof passageSchema>
export type PackHeader = z.infer<typeof packHeaderSchema>

/** Turn a Zod error into one short readable line. */
export function describeIssues(err: z.ZodError): string {
  return err.issues
    .slice(0, 3)
    .map((i) => {
      const path = i.path.map(String).join('.')
      if (i.code === 'invalid_type' && /received undefined/.test(i.message)) return `${path || 'value'} is missing`
      return (path ? path + ': ' : '') + i.message
    })
    .join('; ')
}
