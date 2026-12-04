import { getDb, sql, type User } from "@workspace/db"

import { writeAudit } from "@/features/orgs/server"
import { likeTerm, pageOf, readPage } from "@/lib/api/paging"

import { universitySide } from "./side"

/*
 * Placements in Oversight (the owner's decisions, 4 December 2026): each affiliated college's
 * placement totals for a passing-out year, counting only its students registered with the
 * university: eligible (not opted out), placed (a full-time offer standing: offered or accepted
 * with a package), offers, the highest and median of each placed student's best package, and
 * internships apart. A college's page shows each registered student's status (`studentPlacements`).
 * Reads placement tables only; colleges affiliated now only.
 */

const { sql: raw } = { sql: sql.sql }

type Row = {
  id: string
  name: string
  code: string | null
  students: number
  eligible: number
  placed: number
  offers: number
  internships: number
  highest: number | null
  median: number | null
}

const two = (v: number | null) =>
  v === null ? null : Math.round(Number(v) * 100) / 100

/** The passing-out years any affiliated college's registered students have, newest first. */
async function passingYears(universityId: string) {
  const rows = await getDb().execute<{ year: number }>(raw`
    select distinct pp.passing_year as year
    from university_registrations r
    join org_affiliations a on a.college_id = r.college_id and a.university_id = r.university_id
      and a.status = 'active'
    join placement_profiles pp on pp.org_id = r.college_id and pp.user_id = r.student_id
    where r.university_id = ${universityId} and r.status = 'approved'
      and pp.passing_year is not null
    order by 1 desc`)
  return rows.map((r) => r.year)
}

/** Each affiliated college's placement totals for a passing-out year (?year, ?q, ?page). */
export async function universityPlacements(
  slug: string,
  user: User,
  query: URLSearchParams
) {
  const ctx = await universitySide(slug, user)
  const years = await passingYears(ctx.org.id)
  const askedYear = Number(query.get("year"))
  const year =
    Number.isInteger(askedYear) && askedYear > 1900
      ? askedYear
      : (years[0] ?? null)
  const asked = readPage(query)
  const perPage = asked.perPage ?? 50
  const db = getDb()
  const search = asked.q
    ? raw`and (o.name ilike ${likeTerm(asked.q)} or a.college_code ilike ${likeTerm(asked.q)})`
    : raw``
  const [count] = await db.execute<{ n: number }>(raw`
    select count(*)::int as n from org_affiliations a join organizations o on o.id = a.college_id
    where a.university_id = ${ctx.org.id} and a.status = 'active' ${search}`)
  const at = pageOf(count?.n ?? 0, asked.page ?? 1, perPage)
  const rows =
    year === null
      ? []
      : await db.execute<Row>(raw`
    with page as (
      select o.id, o.name, a.college_code as code
      from org_affiliations a join organizations o on o.id = a.college_id
      where a.university_id = ${ctx.org.id} and a.status = 'active' ${search}
      order by o.name limit ${perPage} offset ${at.offset}
    ),
    s as (
      select r.college_id, r.student_id, pp.opted_out
      from university_registrations r
      join placement_profiles pp on pp.org_id = r.college_id and pp.user_id = r.student_id
      where r.university_id = ${ctx.org.id} and r.status = 'approved'
        and r.college_id in (select id from page) and pp.passing_year = ${year}
    ),
    best as (
      select a.org_id, a.student_id, max(a.offer_ctc) as best,
        count(a.offer_ctc)::int as n, (count(*) - count(a.offer_ctc))::int as intern
      from placement_applications a
      join s on s.college_id = a.org_id and s.student_id = a.student_id
      where a.status in ('offered', 'accepted')
      group by a.org_id, a.student_id
    )
    select p.id, p.name, p.code,
      count(s.student_id)::int as students,
      count(s.student_id) filter (where not s.opted_out)::int as eligible,
      count(best.best)::int as placed,
      coalesce(sum(best.n), 0)::int as offers,
      count(*) filter (where best.intern > 0 and best.best is null)::int as internships,
      max(best.best)::float8 as highest,
      (percentile_cont(0.5) within group (order by best.best))::float8 as median
    from page p
    left join s on s.college_id = p.id
    left join best on best.org_id = s.college_id and best.student_id = s.student_id
    group by p.id, p.name, p.code
    order by p.name`)
  return {
    year,
    years: year !== null && !years.includes(year) ? [year, ...years] : years,
    total: count?.n ?? 0,
    page: at.page,
    pages: at.pages,
    perPage,
    items: [...rows].map((r) => ({
      id: r.id,
      name: r.name,
      code: r.code,
      students: r.students,
      eligible: r.eligible,
      placed: r.placed,
      placedPercent:
        r.eligible > 0 ? Math.round((r.placed / r.eligible) * 1000) / 10 : null,
      offers: r.offers,
      internships: r.internships,
      highest: two(r.highest),
      median: two(r.median),
    })),
  }
}

/** The same for every college at once, as CSV; logged. */
export async function universityPlacementsCsv(
  slug: string,
  user: User,
  query: URLSearchParams
) {
  const all = new URLSearchParams(query)
  all.set("page", "1")
  all.set("perPage", "200")
  const first = await universityPlacements(slug, user, all)
  const items = [...first.items]
  for (let p = 2; p <= first.pages; p++) {
    all.set("page", String(p))
    items.push(...(await universityPlacements(slug, user, all)).items)
  }
  const cell = (v: unknown) => {
    let text = v === null || v === undefined ? "" : String(v)
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`
    return `"${text.replaceAll('"', '""')}"`
  }
  const lines: unknown[][] = [
    [
      "College",
      "Code",
      "Registered students passing out",
      "Eligible",
      "Placed",
      "Placed %",
      "Offers",
      "Internships only",
      "Highest package (₹ lakh)",
      "Median package (₹ lakh)",
    ],
    ...items.map((c) => [
      c.name,
      c.code,
      c.students,
      c.eligible,
      c.placed,
      c.placedPercent,
      c.offers,
      c.internships,
      c.highest,
      c.median,
    ]),
  ]
  const ctx = await universitySide(slug, user)
  await writeAudit(
    ctx,
    "university.export",
    `Downloaded affiliated colleges' placements for ${first.year ?? "no year"}`
  )
  return {
    filename: `placements-${first.year ?? "none"}.csv`,
    body: lines.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n",
  }
}

/**
 * Each of some registered students' placement: their status (placed, internship only, not placed,
 * opted out, or no placement profile), and their best offer's company and package.
 */
export async function studentPlacements(
  collegeId: string,
  studentIds: string[]
) {
  if (studentIds.length === 0) return new Map<string, StudentPlacement>()
  const rows = await getDb().execute<{
    student_id: string
    passing_year: number | null
    opted_out: boolean
    company: string | null
    ctc: number | null
  }>(raw`
    select pp.user_id::text as student_id, pp.passing_year, pp.opted_out, b.company, b.ctc
    from placement_profiles pp
    left join lateral (
      select c.name as company, a.offer_ctc::float8 as ctc
      from placement_applications a
      join placement_drives d on d.id = a.drive_id
      join placement_companies c on c.id = d.company_id
      where a.org_id = pp.org_id and a.student_id = pp.user_id
        and a.status in ('offered', 'accepted')
      order by a.offer_ctc desc nulls last, c.name
      limit 1
    ) b on true
    where pp.org_id = ${collegeId} and pp.user_id = any(${raw.param(studentIds)}::uuid[])`)
  return new Map(
    [...rows].map((r) => [
      r.student_id,
      {
        passingYear: r.passing_year,
        status: (r.ctc !== null
          ? "placed"
          : r.company !== null
            ? "internship"
            : r.opted_out
              ? "opted_out"
              : "not_placed") as
          "placed" | "internship" | "opted_out" | "not_placed",
        company: r.company,
        package: two(r.ctc),
      },
    ])
  )
}

export type StudentPlacement = {
  passingYear: number | null
  status: "placed" | "internship" | "opted_out" | "not_placed"
  company: string | null
  package: number | null
}
