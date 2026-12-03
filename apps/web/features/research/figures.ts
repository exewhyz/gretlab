import { getDb, sql } from "@workspace/db"
import { previousFinancialYears } from "@workspace/judge"

/*
 * Research for the NIRF and NAAC figures, from verified records only, in one SQL pass: NIRF's
 * previous three years (publications and citations, patents, research funding and consultancy
 * received) and NAAC's five (papers in UGC CARE journals, books, chapters and proceedings, funded
 * projects and grants, PhD scholars per guide, consultancy). Publications count by the year on
 * them; patents, projects and scholars by their dates, else that year; money by financial year.
 */

const { sql: raw } = { sql: sql.sql }
const n = (v: unknown) => Number(v ?? 0)

/**
 * The windows for an academic year beginning on `startsOn`: the three and five calendar years
 * and financial years before the one it begins in.
 */
export function researchWindows(startsOn: string) {
  const year = Number(startsOn.slice(0, 4))
  const calendar = (count: number) =>
    Array.from({ length: count }, (_, i) => year - count + i)
  return {
    nirf: { years: calendar(3), fys: previousFinancialYears(startsOn, 3) },
    naac: { years: calendar(5), fys: previousFinancialYears(startsOn, 5) },
  }
}

export async function researchFigures(orgId: string, startsOn: string) {
  const w = researchWindows(startsOn)
  const y3 = raw`${raw.param(w.nirf.years)}::int[]`
  const y5 = raw`${raw.param(w.naac.years)}::int[]`
  const dayYear = (field: string) =>
    raw`coalesce(extract(year from nullif(o.details->>${field}, '')::date)::int, o.year)`
  const [[row], [guides]] = await Promise.all([
    getDb().execute<Record<string, unknown>>(raw`
      select
        count(*) filter (where o.kind in ('journal', 'conference') and o.year = any(${y3}))::int as publications,
        coalesce(sum(o.citations) filter (where o.kind in ('journal', 'conference') and o.year = any(${y3})), 0)::int as citations,
        count(*) filter (where o.kind = 'patent' and o.details->>'status' in ('published', 'granted')
          and ${dayYear("publishedOn")} = any(${y3}))::int as patents_published,
        count(*) filter (where o.kind = 'patent' and o.details->>'status' = 'granted'
          and ${dayYear("grantedOn")} = any(${y3}))::int as patents_granted,
        coalesce(sum(m.r3) filter (where o.kind = 'project'), 0)::float8 as funding3,
        coalesce(sum(m.r3) filter (where o.kind = 'consultancy'), 0)::float8 as consultancy3,
        count(*) filter (where o.kind = 'journal' and o.indexed ? 'ugc_care' and o.year = any(${y5}))::int as ugc_papers,
        count(*) filter (where o.kind in ('book', 'chapter', 'conference') and o.year = any(${y5}))::int as books_chapters,
        count(*) filter (where o.kind = 'project' and ${dayYear("startsOn")} = any(${y5}))::int as projects,
        coalesce(sum(m.r5) filter (where o.kind = 'project'), 0)::float8 as funding5,
        coalesce(sum(m.r5) filter (where o.kind = 'consultancy'), 0)::float8 as consultancy5,
        count(*) filter (where o.kind = 'phd' and ${dayYear("registeredOn")} = any(${y5}))::int as phd_registered,
        count(*) filter (where o.kind = 'phd' and o.details->>'status' = 'awarded'
          and ${dayYear("awardedOn")} = any(${y5}))::int as phd_awarded
      from research_outputs o
      left join lateral (
        select
          coalesce(sum(e.value::text::numeric) filter (where e.key = any(${raw.param(w.nirf.fys)}::text[])), 0) as r3,
          coalesce(sum(e.value::text::numeric) filter (where e.key = any(${raw.param(w.naac.fys)}::text[])), 0) as r5
        from jsonb_each(coalesce(o.details->'received', '{}'::jsonb)) e
        where jsonb_typeof(e.value) = 'number'
      ) m on true
      where o.org_id = ${orgId} and o.status = 'verified'`),
    getDb().execute<Record<string, unknown>>(raw`
      select count(distinct a.user_id)::int as guides
      from research_outputs o join research_authors a on a.output_id = o.id
      where o.org_id = ${orgId} and o.status = 'verified' and o.kind = 'phd'`),
  ])
  return {
    windows: w,
    publications: n(row?.publications),
    citations: n(row?.citations),
    patentsPublished: n(row?.patents_published),
    patentsGranted: n(row?.patents_granted),
    funding3: n(row?.funding3),
    consultancy3: n(row?.consultancy3),
    ugcPapers: n(row?.ugc_papers),
    booksChapters: n(row?.books_chapters),
    projects: n(row?.projects),
    funding5: n(row?.funding5),
    consultancy5: n(row?.consultancy5),
    phdRegistered: n(row?.phd_registered),
    phdAwarded: n(row?.phd_awarded),
    guides: n(guides?.guides),
  }
}
