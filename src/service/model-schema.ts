import { z } from 'zod'

const routeName = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,127}$/u)
export const modelSettings = z
  .strictObject({
    endpoint: z.url().max(2048),
    provider: routeName,
    model: routeName,
    maxOutputTokens: z.number().int().min(1).max(8192),
    apiKey: z
      .string()
      .regex(/^[\x21-\x7e]{16,512}$/u)
      .optional()
  })
  .superRefine((value, ctx) => {
    const url = new URL(value.endpoint)
    if (
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      /[\s\u0000-\u001f\u007f]/u.test(value.endpoint) ||
      !['http:', 'https:'].includes(url.protocol)
    )
      ctx.addIssue({ code: 'custom', message: 'Invalid model endpoint' })
  })
export type StoredModel = z.infer<typeof modelSettings> & {
  apiKey: string
  revision: string
}
