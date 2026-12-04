import { getDb, sql, type User } from "@workspace/db"
import { share } from "@workspace/judge"

import { collegeNirf } from "@/features/accreditation/figures"
import { writeAudit } from "@/features/orgs/server"
import { likeTerm, pageOf, readPage } from "@/lib/api/paging"

import { universitySide } from "./side"

/*
 * NIRF figures in Oversight (the owner's decision, 4 December 2026: every affiliated college,
 * totals only): each college's own current academic year, worked out from its data whether or not
 * it switched on its NIRF and NAAC module (`collegeNirf`). A page of colleges at a time, a few
 * worked out at once.
 */

const { sql: raw } = { sql: sql.sql }

const AT_ONCE = 4

async function inBatches<T, R>(items: T[], work: (item: T) => Promise<R>) {
  const out: R[] = []
  for (let i = 0; i < items.length; i += AT_ONCE)
    out.push(...(await Promise.all(items.slice(i, i + AT_ONCE).map(work))))
  return out
}

type Figures = NonNullable<Awaited<ReturnType<typeof collegeNirf>>>

const shape = (f: Figures | null) =>
  f && {
    ...f,
    phdPercent: share(f.phd, f.faculty),
    inTimePercent:
      f.graduating === null ? null : share(f.inTime ?? 0, f.graduating),
    passPercent: f.appeared === null ? null : share(f.passed ?? 0, f.appeared),
  }

/** Each affiliated college's NIRF figures (?q, ?page). */
export async function universityNirf(
  slug: string,
  user: User,
  query: URLSearchParams
) {
  const ctx = await universitySide(slug, user)
  const asked = readPage(query)
  const perPage = Math.min(asked.perPage ?? 20, 50)
  const db = getDb()
  const search = asked.q
    ? raw`and (o.name ilike ${likeTerm(asked.q)} or a.college_code ilike ${likeTerm(asked.q)})`
    : raw``
  const [count] = await db.execute<{ n: number }>(raw`
    select count(*)::int as n from org_affiliations a join organizations o on o.id = a.college_id
    where a.university_id = ${ctx.org.id} and a.status = 'active' ${search}`)
  const at = pageOf(count?.n ?? 0, asked.page ?? 1, perPage)
  const colleges = await db.execute<{
    id: string
    name: string
    code: string | null
  }>(raw`
    select o.id, o.name, a.college_code as code
    from org_affiliations a join organizations o on o.id = a.college_id
    where a.university_id = ${ctx.org.id} and a.status = 'active' ${search}
    order by o.name limit ${perPage} offset ${at.offset}`)
  const figures = await inBatches([...colleges], (c) => collegeNirf(c.id))
  return {
    total: count?.n ?? 0,
    page: at.page,
    pages: at.pages,
    perPage,
    items: [...colleges].map((c, i) => ({
      id: c.id,
      name: c.name,
      code: c.code,
      figures: shape(figures[i] ?? null),
    })),
  }
}

/** Every affiliated college's NIRF figures as CSV; logged. */
export async function universityNirfCsv(slug: string, user: User) {
  const all = new URLSearchParams({ page: "1", perPage: "50" })
  const first = await universityNirf(slug, user, all)
  const items = [...first.items]
  for (let p = 2; p <= first.pages; p++) {
    all.set("page", String(p))
    items.push(...(await universityNirf(slug, user, all)).items)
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
      "Academic year",
      "Programs marked",
      "Students",
      "Faculty",
      "Students per faculty",
      "Faculty with a PhD %",
      "Graduating batch",
      "Graduated in time %",
      "Appeared",
      "Passed %",
    ],
    ...items.map(({ name, code, figures: f }) => [
      name,
      code,
      f?.year ?? "No academic year",
      f?.programs,
      f?.students,
      f?.faculty,
      f?.perFaculty,
      f?.phdPercent,
      f?.graduating,
      f?.inTimePercent,
      f?.appeared,
      f?.passPercent,
    ]),
  ]
  const ctx = await universitySide(slug, user)
  await writeAudit(
    ctx,
    "university.export",
    "Downloaded affiliated colleges' NIRF figures"
  )
  return {
    filename: "nirf-colleges.csv",
    body: lines.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n",
  }
}
