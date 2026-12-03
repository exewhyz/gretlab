import { z } from "zod"

/*
 * The accreditation module's forms (browser-safe: zod only). The server checks that groups and
 * years belong to the organization.
 */

export const LEVELS = ["ug", "pg", "diploma", "phd"] as const
export const LEVEL_LABEL: Record<(typeof LEVELS)[number], string> = {
  ug: "Undergraduate",
  pg: "Postgraduate",
  diploma: "Diploma",
  phd: "PhD",
}

/** A group counted as a program: its level and how many years it takes. */
export const programSchema = z.object({
  groupId: z.uuid(),
  level: z.enum(LEVELS),
  durationYears: z.number().int().min(1).max(8),
})

/** A program's sanctioned intake for one academic year; null clears it. */
export const intakeSchema = z.object({
  yearId: z.uuid(),
  sanctioned: z.number().int().min(0).max(100_000).nullable(),
})

/** The organization's own state, for counting students from within it. */
export const accreditationSettingsSchema = z.object({
  state: z.string().trim().max(60),
})
