import { alumni, getDb, sql, users, type User } from "@workspace/db"

import { writeAudit } from "@/features/orgs/server"
import { ApiError } from "@/lib/api/route"
import { unseal } from "@/lib/sealed"

import { alumniContext, SEAL } from "./server"

/*
 * The alumni office's figures and the register's CSV, each counted in the database so any number
 * of alumni is one query; and the alumni counts the NAAC metrics read (alumniCounts).
 */

const { asc, eq, sql: raw } = { ...sql, sql: sql.sql }

/** The office's figures: totals, by batch, and where alumni work (companies merged by case). */
export async function alumniFigures(slug: string, user: User) {
  const { ctx, can } = await alumniContext(slug, user)
  if (!can.view)
    throw new ApiError(
      403,
      "forbidden",
      "The alumni figures are for the alumni office."
    )
  const db = getDb()
  const org = ctx.org.id
  const [[totals], batches, companies] = await Promise.all([
    db.execute<{
      total: number
      in_touch: number
      listed: number
      working: number
      higher_studies: number
    }>(raw`
      select count(*)::int as total,
        count(*) filter (where profile_updated_at > now() - interval '365 days')::int as in_touch,
        count(*) filter (where listed)::int as listed,
        count(*) filter (where trim(company) <> '')::int as working,
        count(*) filter (where trim(higher_studies) <> '')::int as higher_studies
      from alumni where org_id = ${org}`),
    db.execute<{ year: number | null; count: number; in_touch: number }>(raw`
      select passing_year as year, count(*)::int as count,
        count(*) filter (where profile_updated_at > now() - interval '365 days')::int as in_touch
      from alumni where org_id = ${org}
      group by passing_year order by passing_year desc nulls last`),
    db.execute<{ company: string; count: number }>(raw`
      select min(trim(company)) as company, count(*)::int as count
      from alumni where org_id = ${org} and trim(company) <> ''
      group by lower(trim(company))
      order by count(*) desc, min(trim(company)) asc limit 10`),
  ])
  return {
    totals: {
      total: totals?.total ?? 0,
      inTouch: totals?.in_touch ?? 0,
      listed: totals?.listed ?? 0,
      working: totals?.working ?? 0,
      higherStudies: totals?.higher_studies ?? 0,
    },
    byBatch: batches.map((b) => ({
      year: b.year,
      count: b.count,
      inTouch: b.in_touch,
    })),
    companies: companies.map((c) => ({ company: c.company, count: c.count })),
  }
}

const cell = (v: unknown) => {
  let text = v === null || v === undefined ? "" : String(v)
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`
  return `"${text.replaceAll('"', '""')}"`
}

/** The whole register as CSV, formulas defused; logged. */
export async function alumniCsv(slug: string, user: User) {
  const { ctx, can } = await alumniContext(slug, user)
  if (!can.view)
    throw new ApiError(
      403,
      "forbidden",
      "The alumni register is for the alumni office."
    )
  const rows = await getDb()
    .select({ a: alumni, name: users.name, email: users.email })
    .from(alumni)
    .innerJoin(users, eq(users.id, alumni.userId))
    .where(eq(alumni.orgId, ctx.org.id))
    .orderBy(
      raw`${alumni.passingYear} desc nulls last`,
      asc(users.name),
      asc(users.email)
    )
  const lines: unknown[][] = [
    [
      "Name",
      "Email",
      "Phone",
      "Passing year",
      "Branch",
      "Company",
      "Role",
      "City",
      "Higher studies",
      "LinkedIn",
      "In the directory",
      "Contactable",
      "Profile updated",
      "How added",
    ],
    ...rows.map(({ a, name, email }) => [
      name ?? "",
      email,
      unseal(SEAL, a.phone) ?? "",
      a.passingYear ?? "",
      a.branch,
      a.company,
      a.role,
      a.city,
      a.higherStudies,
      a.linkedin,
      a.listed ? "Yes" : "No",
      a.contactable ? "Yes" : "No",
      a.profileUpdatedAt ? a.profileUpdatedAt.toISOString().slice(0, 10) : "",
      a.source === "graduated" ? "Graduated here" : "Added by the office",
    ]),
  ]
  await writeAudit(
    ctx,
    "alumni.export",
    `Downloaded the alumni register (${rows.length} alumni)`
  )
  return {
    filename: `alumni-${ctx.org.slug}.csv`,
    body: lines.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n",
  }
}

/** For NAAC: alumni registered and in touch, and the year's alumni events and alumni job posts. */
export async function alumniCounts(
  orgId: string,
  startsOn: string,
  endsOn: string
) {
  const [row] = await getDb().execute<{
    total: number
    in_touch: number
    events: number
    jobs: number
  }>(raw`
    select
      (select count(*)::int from alumni where org_id = ${orgId}) as total,
      (select count(*)::int from alumni where org_id = ${orgId}
        and profile_updated_at > now() - interval '365 days') as in_touch,
      (select count(*)::int from alumni_posts where org_id = ${orgId} and kind = 'event'
        and not hidden and starts_at >= ${startsOn}::date and starts_at < ${endsOn}::date + 1) as events,
      (select count(*)::int from alumni_posts p where p.org_id = ${orgId} and p.kind = 'job'
        and not p.hidden and p.created_at >= ${startsOn}::date and p.created_at < ${endsOn}::date + 1
        and exists (select 1 from alumni a where a.org_id = p.org_id and a.user_id = p.author_id)) as jobs`)
  return {
    total: row?.total ?? 0,
    inTouch: row?.in_touch ?? 0,
    events: row?.events ?? 0,
    jobs: row?.jobs ?? 0,
  }
}
