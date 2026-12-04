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

const text = (max: number) => z.string().trim().max(max).default("")

/** An alumnus's own profile. */
export const alumniProfileSchema = z.object({
  company: text(120),
  role: text(120),
  city: text(80),
  higherStudies: text(200),
  linkedin: z
    .string()
    .trim()
    .max(300)
    .refine(
      (v) => v === "" || /^https:\/\/([a-z]+\.)?linkedin\.com\/\S+$/i.test(v),
      "A LinkedIn address starting https://www.linkedin.com/"
    )
    .default(""),
  note: text(500),
  phone: z
    .string()
    .trim()
    .refine(
      (v) => v === "" || /^\+?[0-9 ()-]{7,20}$/.test(v),
      "A phone number, like +91 98450 12345"
    )
    .default(""),
  listed: z.boolean(),
  contactable: z.boolean(),
})
export type AlumniProfileInput = z.infer<typeof alumniProfileSchema>
