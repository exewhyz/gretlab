import { normalizeDoi, RESEARCH_INDEXES } from "@workspace/judge"
import { z } from "zod"

/*
 * Research records' forms (browser-safe: zod and @workspace/judge only). One schema per kind,
 * so a patent can't carry a project's money and every record's details are checked the same way
 * in the browser and on the server.
 */

const day = z.union([z.literal(""), z.iso.date()]).default("")
const money = z.number().int().min(0).max(100_000_000_000)
/** Rupees received by financial year: { "2024-25": 500000 }. */
const received = z
  .record(
    z.string().regex(/^\d{4}-\d{2}$/, "A financial year, like 2024-25"),
    money
  )
  .default({})

const base = {
  title: z.string().trim().min(1, "Give the title").max(500),
  year: z.number().int().min(1950).max(2100).nullable().default(null),
  evidence: z
    .string()
    .trim()
    .max(500)
    .refine(
      (v) => v === "" || /^https?:\/\/\S+\.\S+$/i.test(v),
      "A full address, like https://…"
    )
    .default(""),
  /** The organization's own people on it besides the one saving (co-authors, a co-PI). */
  coAuthors: z.array(z.uuid()).max(30).default([]),
}

const publication = {
  ...base,
  doi: z
    .string()
    .trim()
    .max(300)
    .default("")
    .refine(
      (v) => v === "" || normalizeDoi(v) !== null,
      "Not a DOI (like 10.1145/3368089)"
    ),
  venue: z.string().trim().max(300).default(""),
  issn: z.string().trim().max(20).default(""),
  isbn: z.string().trim().max(20).default(""),
  indexed: z.array(z.enum(RESEARCH_INDEXES)).max(3).default([]),
  /** Every author as published, in order. */
  authors: z.array(z.string().trim().min(1).max(200)).max(100).default([]),
  details: z.object({}).default({}),
}

export const outputSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("journal"), ...publication }),
  z.object({ kind: z.literal("conference"), ...publication }),
  z.object({ kind: z.literal("book"), ...publication }),
  z.object({ kind: z.literal("chapter"), ...publication }),
  z.object({
    kind: z.literal("patent"),
    ...base,
    details: z.object({
      number: z.string().trim().max(60).default(""),
      status: z.enum(["filed", "published", "granted"]),
      filedOn: day,
      publishedOn: day,
      grantedOn: day,
    }),
  }),
  z.object({
    kind: z.literal("project"),
    ...base,
    details: z.object({
      agency: z.string().trim().min(1, "Name the funding agency").max(200),
      agencyType: z.enum([
        "government",
        "non_government",
        "industry",
        "international",
      ]),
      role: z.enum(["pi", "co_pi"]),
      sanctioned: money.default(0),
      startsOn: day,
      endsOn: day,
      received,
    }),
  }),
  z.object({
    kind: z.literal("consultancy"),
    ...base,
    details: z.object({
      client: z.string().trim().min(1, "Name the client").max(200),
      received,
    }),
  }),
  z.object({
    kind: z.literal("phd"),
    ...base,
    details: z.object({
      scholar: z.string().trim().min(1, "Name the scholar").max(200),
      status: z.enum(["registered", "awarded"]),
      registeredOn: day,
      awardedOn: day,
    }),
  }),
])

export type OutputInput = z.infer<typeof outputSchema>

/** The research cell verifies a record, or returns it with a note. */
export const reviewSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("verify") }),
  z.object({
    action: z.literal("return"),
    note: z.string().trim().min(1, "Say what to fix").max(1000),
  }),
])

export const AGENCY_TYPE_LABEL: Record<string, string> = {
  government: "Government",
  non_government: "Non-government",
  industry: "Industry",
  international: "International",
}
export const STATUS_LABEL: Record<string, string> = {
  submitted: "Waiting to be verified",
  verified: "Verified",
  returned: "Returned",
}
