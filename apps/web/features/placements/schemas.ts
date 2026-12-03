import { z } from "zod"

/*
 * The placement cell's forms (browser-safe: zod and @workspace/judge only). The server checks
 * the rest (groups, contests and companies belong to the organization).
 */

export const companySchema = z.object({
  name: z.string().trim().min(1, "Name the company").max(120),
  website: z
    .string()
    .trim()
    .max(300)
    .refine(
      (v) => v === "" || /^https?:\/\/\S+\.\S+$/i.test(v),
      "A full address, like https://…"
    )
    .default(""),
  sector: z.string().trim().max(80).default(""),
  contact: z.string().trim().max(500).default(""),
  notes: z.string().trim().max(2000).default(""),
})

export const roundSchema = z.object({
  /** Kept across saves so results follow the round; a new round has none. */
  id: z.string().trim().max(40).optional(),
  name: z.string().trim().min(1, "Name each round").max(80),
  kind: z.enum(["contest", "recorded"]),
  minScore: z.number().min(0).max(1_000_000).nullable().default(null),
  top: z.number().int().min(1).max(100_000).nullable().default(null),
})

export const driveSchema = z
  .object({
    companyId: z.uuid(),
    title: z.string().trim().min(1, "Give the drive a title").max(120),
    role: z.string().trim().max(120).default(""),
    kind: z.enum(["full_time", "internship"]).default("full_time"),
    ctc: z.number().min(0).max(1000),
    stipend: z.number().int().min(0).max(10_000_000).nullable().default(null),
    location: z.string().trim().max(120).default(""),
    description: z.string().trim().max(20_000).default(""),
    opensAt: z.iso.datetime({ offset: true }),
    closesAt: z.iso.datetime({ offset: true }),
    audience: z.array(z.uuid()).max(500).default([]),
    passingYear: z.number().int().min(2000).max(2100).nullable().default(null),
    minCgpa: z.number().min(0).max(10).nullable().default(null),
    maxBacklogs: z.number().int().min(0).max(50).nullable().default(null),
    rounds: z.array(roundSchema).max(10).default([]),
    expectedUpdatedAt: z.string().optional(),
  })
  .refine((d) => new Date(d.closesAt) > new Date(d.opensAt), {
    message: "Applications must close after they open.",
    path: ["closesAt"],
  })

export const driveStatusSchema = z.object({
  status: z.enum(["draft", "open", "closed", "completed"]),
})

export const placementSettingsSchema = z.object({
  mode: z.enum(["one", "unlimited"]),
  dreamMultiple: z.number().min(1).max(10),
})

/** A student's own placement profile. */
export const placementProfileSchema = z.object({
  resumeUrl: z
    .string()
    .trim()
    .max(500)
    .refine(
      (v) => v === "" || /^https:\/\/\S+\.\S+$/i.test(v),
      "A full https:// address, like a Google Drive or GitHub link"
    )
    .default(""),
  skills: z.string().trim().max(500).default(""),
  note: z.string().trim().max(1000).default(""),
  optedOut: z.boolean().default(false),
})

/** What the office sets for one student: their passing-out year and a CGPA by hand. */
export const studentPlacementSchema = z.object({
  passingYear: z.number().int().min(2000).max(2100).nullable(),
  cgpaOverride: z.number().min(0).max(10).nullable(),
})

/** The office sets a passing-out year for a whole class at once. */
export const classPassingYearSchema = z.object({
  groupId: z.uuid(),
  passingYear: z.number().int().min(2000).max(2100),
})
