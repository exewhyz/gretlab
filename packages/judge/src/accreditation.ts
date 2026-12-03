/**
 * NIRF and NAAC data (the owner's decisions, 3 December 2026): GretLab's own figures laid out as
 * the ranking's and accreditation's tables, plus the few inputs they need that GretLab didn't
 * keep. These are the pure parts: the lists, reading import cells, and the arithmetic every
 * table shares. Unit-tested.
 */

/** Social and economic categories, as Indian admissions record them. */
export const CATEGORIES = ["general", "ews", "obc", "sc", "st"] as const
export type Category = (typeof CATEGORIES)[number]

export const CATEGORY_LABEL: Record<Category, string> = {
  general: "General",
  ews: "EWS",
  obc: "OBC",
  sc: "SC",
  st: "ST",
}

/** India's 28 states and 8 union territories. */
export const INDIAN_STATES = [
  "Andhra Pradesh",
  "Arunachal Pradesh",
  "Assam",
  "Bihar",
  "Chhattisgarh",
  "Goa",
  "Gujarat",
  "Haryana",
  "Himachal Pradesh",
  "Jharkhand",
  "Karnataka",
  "Kerala",
  "Madhya Pradesh",
  "Maharashtra",
  "Manipur",
  "Meghalaya",
  "Mizoram",
  "Nagaland",
  "Odisha",
  "Punjab",
  "Rajasthan",
  "Sikkim",
  "Tamil Nadu",
  "Telangana",
  "Tripura",
  "Uttar Pradesh",
  "Uttarakhand",
  "West Bengal",
  "Andaman and Nicobar Islands",
  "Chandigarh",
  "Dadra and Nagar Haveli and Daman and Diu",
  "Delhi",
  "Jammu and Kashmir",
  "Ladakh",
  "Lakshadweep",
  "Puducherry",
] as const

export const OUTSIDE_INDIA = "Outside India"

const squash = (v: string) => v.trim().replace(/\s+/g, " ").toLowerCase()

const CATEGORY_WORDS: Record<string, Category> = {
  general: "general",
  gen: "general",
  gn: "general",
  open: "general",
  oc: "general",
  ur: "general",
  unreserved: "general",
  ews: "ews",
  obc: "obc",
  bc: "obc",
  sc: "sc",
  st: "st",
}

/** A category from an import cell or form: empty is "not given". */
export function readCategory(
  cell: string
):
  | { value: Category | ""; problem?: undefined }
  | { value?: undefined; problem: string } {
  const v = squash(cell)
  if (v === "") return { value: "" }
  const found = CATEGORY_WORDS[v]
  return found
    ? { value: found }
    : { problem: "Category: one of General, EWS, OBC, SC or ST" }
}

/** A home state from an import cell or form: a state or union territory, or outside India. */
export function readHomeState(
  cell: string
):
  | { value: string; problem?: undefined }
  | { value?: undefined; problem: string } {
  const v = squash(cell)
  if (v === "") return { value: "" }
  if (
    [
      "outside india",
      "abroad",
      "foreign",
      "overseas",
      "international",
    ].includes(v)
  )
    return { value: OUTSIDE_INDIA }
  const found = INDIAN_STATES.find((s) => s.toLowerCase() === v)
  return found
    ? { value: found }
    : {
        problem:
          "Home state: an Indian state or union territory, or Outside India",
      }
}

const one = (n: number) => Math.round(n * 10) / 10

/** A percentage to one place; none of nothing. */
export function share(part: number, whole: number) {
  return whole > 0 ? one((part / whole) * 100) : null
}

/** Students per full-time teacher, to one place; none without teachers. */
export function studentsPerFaculty(students: number, faculty: number) {
  return faculty > 0 ? one(students / faculty) : null
}

/** Applications per seat, to one place. */
export function demandRatio(applications: number, seats: number) {
  return seats > 0 ? one(applications / seats) : null
}

/** The middle value (the mean of the middle two); none of nothing. */
export function median(values: number[]) {
  if (values.length === 0) return null
  const s = [...values].sort((a, b) => a - b)
  const mid = s.length / 2
  return s.length % 2 ? s[Math.floor(mid)]! : (s[mid - 1]! + s[mid]!) / 2
}

/**
 * Whether a student graduated within the program's stipulated time: by the anniversary of
 * their admission after `years` years, with half a year's grace for results that come late.
 * Days are "YYYY-MM-DD".
 */
export function inStipulatedTime(
  admittedOn: string,
  graduatedOn: string | null,
  years: number
) {
  if (!graduatedOn) return false
  const by = new Date(`${admittedOn}T00:00:00Z`)
  by.setUTCFullYear(by.getUTCFullYear() + years)
  by.setUTCDate(by.getUTCDate() + 183)
  return new Date(`${graduatedOn}T00:00:00Z`) <= by
}

/** The organization's NIRF and NAAC settings (module_settings.accreditation): its own state. */
export function readAccreditationSettings(moduleSettings: unknown): {
  state: string
} {
  const raw = (moduleSettings as { accreditation?: { state?: unknown } } | null)
    ?.accreditation?.state
  return {
    state:
      typeof raw === "string" &&
      (INDIAN_STATES as readonly string[]).includes(raw)
        ? raw
        : "",
  }
}
