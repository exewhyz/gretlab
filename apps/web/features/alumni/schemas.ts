import { z } from "zod"

/** One alumnus the office adds. */
export const addAlumnusSchema = z.object({
  email: z.email().transform((e) => e.toLowerCase()),
  name: z.string().trim().min(1).max(120),
  passingYear: z
    .number()
    .int()
    .min(1900)
    .max(new Date().getUTCFullYear() + 1),
  branch: z.string().trim().max(120).default(""),
})
export type AddAlumnusInput = z.infer<typeof addAlumnusSchema>

export const importAlumniSchema = z.object({ text: z.string().max(1_000_000) })
