/**
 * Alumni (pure rules): who's in touch, what a viewer sees of an alumnus in the directory, whether
 * a post is still open, reading a line of an alumni list, and the office's figures.
 */

export type Alumnus = {
  userId: string
  name: string | null
  email: string
  phone: string | null
  passingYear: number | null
  branch: string
  company: string
  role: string
  city: string
  higherStudies: string
  linkedin: string
  note: string
  /** Shown in the directory to other alumni and current students. */
  listed: boolean
  /** Email and phone shown there too. */
  contactable: boolean
  /** When they last updated their profile; null if never. */
  updatedAt: Date | null
}

/** Who's looking: the alumni office, the alumnus themselves, or another member. */
export type Viewer = "office" | "self" | "member"

const YEAR_MS = 365 * 24 * 60 * 60 * 1000

/** In touch: they updated their profile within the last year. */
export function inTouch(updatedAt: Date | null, now: Date) {
  return updatedAt !== null && now.getTime() - updatedAt.getTime() <= YEAR_MS
}

/** The passing year of a batch: the calendar year its academic year ends in ("YYYY-MM-DD"). */
export function passingYearOf(endsOn: string) {
  return Number(endsOn.slice(0, 4))
}

/**
 * What a viewer sees of an alumnus, or null when hidden: the office and the alumnus see
 * everything; other members see listed alumni only, with email and phone only when contactable.
 */
export function seenAs(a: Alumnus, viewer: Viewer) {
  if (viewer === "member" && !a.listed) return null
  const contact = viewer !== "member" || a.contactable
  return {
    ...a,
    email: contact ? a.email : null,
    phone: contact ? a.phone : null,
  }
}

/** Whether a post is open: a job until the end of its closing day (UTC), an event until it ends. */
export function postOpen(
  post: {
    kind: "notice" | "event" | "job"
    closesOn: string | null
    endsAt: Date | null
  },
  now: Date
) {
  if (post.kind === "job")
    return (
      post.closesOn === null || post.closesOn >= now.toISOString().slice(0, 10)
    )
  if (post.kind === "event") return post.endsAt === null || post.endsAt > now
  return true
}

export type AlumniLine = {
  email: string
  name: string
  passingYear: number
  branch: string
}

const EMAIL = /^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/

/** One line of a pasted alumni list: email, name, passing year, and optionally the branch. */
export function readAlumniLine(
  line: string,
  thisYear: number
): { ok: true; value: AlumniLine } | { ok: false; error: string } {
  const cells = line.split(/\t|,/).map((c) => c.trim())
  const [email = "", name = "", year = "", branch = ""] = cells
  if (!EMAIL.test(email)) return { ok: false, error: "Not an email address" }
  if (!name) return { ok: false, error: "A name is needed" }
  if (!/^\d{4}$/.test(year))
    return { ok: false, error: "The passing year should be like 2019" }
  const passingYear = Number(year)
  if (passingYear < 1900 || passingYear > thisYear + 1)
    return {
      ok: false,
      error: `The passing year should be between 1900 and ${thisYear + 1}`,
    }
  return {
    ok: true,
    value: { email: email.toLowerCase(), name, passingYear, branch },
  }
}

/** The office's figures over its alumni. */
export function alumniFigures(alumni: Alumnus[], now: Date) {
  const batches = new Map<number | null, number>()
  const companies = new Map<string, { company: string; count: number }>()
  let touch = 0
  let listed = 0
  let higher = 0
  for (const a of alumni) {
    batches.set(a.passingYear, (batches.get(a.passingYear) ?? 0) + 1)
    if (inTouch(a.updatedAt, now)) touch++
    if (a.listed) listed++
    if (a.higherStudies.trim()) higher++
    const company = a.company.trim()
    if (company) {
      const key = company.toLowerCase()
      const c = companies.get(key) ?? { company, count: 0 }
      c.count++
      companies.set(key, c)
    }
  }
  return {
    total: alumni.length,
    inTouch: touch,
    listed,
    higherStudies: higher,
    byBatch: [...batches]
      .map(([year, count]) => ({ year, count }))
      .sort((a, b) => (b.year ?? -1) - (a.year ?? -1)),
    companies: [...companies.values()]
      .sort((a, b) => b.count - a.count || a.company.localeCompare(b.company))
      .slice(0, 10),
  }
}
