import {
  academicYears,
  accreditationPrograms,
  getDb,
  organizations,
  orgGroups,
  sql,
  type User,
} from "@workspace/db"
import {
  OUTSIDE_INDIA,
  readAccreditationSettings,
  share,
  studentsPerFaculty,
} from "@workspace/judge"

import { pathName } from "@/features/campus/people"
import { researchFigures } from "@/features/research/figures"
import type { OrgContext } from "@/features/orgs/server"
import { notFound } from "@/lib/api/route"

import { LEVEL_LABEL } from "./schemas"
import { accreditationContext, programsOf, yearsOf } from "./server"

/*
 * The NIRF tables for an academic year, each counted in one SQL pass so a university of any
 * size is a handful of queries: student strength, graduation outcomes, faculty, and results.
 * Every figure here says how it's counted (the page shows it); nothing is the official form.
 */

const { sql: raw } = { sql: sql.sql }

type Year = Awaited<ReturnType<typeof yearsOf>>[number]

/** What the counts need of an organization: its id and its groups (a university reads a college's). */
type Scope = {
  org: Pick<OrgContext["org"], "id">
  groups: OrgContext["groups"]
}

/** Each group with the program it belongs to (itself, or the nearest program above it). */
function programMap(ctx: Scope, programIds: Set<string>) {
  const parent = new Map(ctx.groups.map((g) => [g.id, g.parentId]))
  const pairs: [string, string][] = []
  for (const g of ctx.groups) {
    for (let at: string | null | undefined = g.id; at; at = parent.get(at))
      if (programIds.has(at)) {
        pairs.push([g.id, at])
        break
      }
  }
  return raw`(select * from unnest(
    ${raw.param(pairs.map((p) => p[0]))}::uuid[],
    ${raw.param(pairs.map((p) => p[1]))}::uuid[]
  ) as p(group_id, program_id))`
}

const n = (v: unknown) => Number(v ?? 0)

/** 1. Sanctioned and total student strength, by program, from the year's enrolments. */
async function strength(
  ctx: Scope,
  year: Year,
  programIds: Set<string>,
  state: string
) {
  const rows = await getDb().execute<Record<string, unknown>>(raw`
    with prog as ${programMap(ctx, programIds)},
    s as (
      select prog.program_id, r.gender, r.category, r.home_state
      from enrolments e
      join prog on prog.group_id = e.group_id
      left join student_records r on r.org_id = e.org_id and r.user_id = e.user_id
      where e.org_id = ${ctx.org.id} and e.year_id = ${year.id}
        and e.status in ('active', 'graduated')
    )
    select program_id::text, grouping(program_id)::int as total_row,
      count(*)::int as students,
      count(*) filter (where gender = 'male')::int as male,
      count(*) filter (where gender = 'female')::int as female,
      count(*) filter (where coalesce(gender, '') not in ('male', 'female'))::int as other_gender,
      count(*) filter (where ${state} <> '' and home_state = ${state})::int as within_state,
      count(*) filter (where coalesce(home_state, '') not in ('', ${state}, ${OUTSIDE_INDIA}))::int as other_states,
      count(*) filter (where home_state = ${OUTSIDE_INDIA})::int as outside_india,
      count(*) filter (where coalesce(home_state, '') = '')::int as state_not_given,
      count(*) filter (where category in ('sc', 'st', 'obc'))::int as socially_challenged,
      count(*) filter (where category = 'sc')::int as sc,
      count(*) filter (where category = 'st')::int as st,
      count(*) filter (where category = 'obc')::int as obc,
      count(*) filter (where category = 'ews')::int as ews,
      count(*) filter (where category = 'general')::int as general,
      count(*) filter (where coalesce(category, '') = '')::int as category_not_given
    from s group by rollup(program_id)`)
  return rows
}

/**
 * 2. Graduation outcomes for the batch whose stipulated time ends with this year: admitted in
 * the academic year that started the program's length minus one before this one, graduated in time (by their admission plus its years and half a
 * year: `inStipulatedTime`), placed (a full-time offer standing), the median package of the
 * placed, and going to higher studies. A student's program is the one of their latest class.
 */
async function outcomes(ctx: Scope, year: Year, programIds: Set<string>) {
  return getDb().execute<Record<string, unknown>>(raw`
    with prog as ${programMap(ctx, programIds)},
    latest as (
      select distinct on (e.user_id) e.user_id, prog.program_id
      from enrolments e
      join academic_years y on y.id = e.year_id
      join prog on prog.group_id = e.group_id
      where e.org_id = ${ctx.org.id}
      order by e.user_id, y.starts_on desc
    ),
    cohort as (
      select l.user_id, l.program_id, ap.duration_years, r.admitted_on::date as admitted
      from latest l
      join accreditation_programs ap on ap.group_id = l.program_id
      join student_records r on r.org_id = ${ctx.org.id} and r.user_id = l.user_id
      where r.admitted_on::date >= ${year.startsOn}::date - make_interval(years => ap.duration_years - 1)
        and r.admitted_on::date < ${year.startsOn}::date - make_interval(years => ap.duration_years - 1) + interval '1 year'
    ),
    graduated as (
      select e.user_id, min(y.ends_on::date) as on_day
      from enrolments e join academic_years y on y.id = e.year_id
      where e.org_id = ${ctx.org.id} and e.status = 'graduated'
      group by e.user_id
    ),
    best as (
      select a.student_id, max(a.offer_ctc) as ctc
      from placement_applications a
      where a.org_id = ${ctx.org.id} and a.status in ('offered', 'accepted')
        and a.offer_ctc is not null
      group by a.student_id
    )
    select c.program_id::text, grouping(c.program_id)::int as total_row,
      count(*)::int as admitted,
      count(*) filter (where g.on_day is not null
        and g.on_day <= c.admitted + make_interval(years => c.duration_years) + interval '183 days')::int as in_time,
      count(b.ctc)::int as placed,
      (percentile_cont(0.5) within group (order by b.ctc))::float8 as median_ctc,
      count(*) filter (where pp.progression = 'higher_studies')::int as higher_studies
    from cohort c
    left join graduated g on g.user_id = c.user_id
    left join best b on b.student_id = c.user_id
    left join placement_profiles pp on pp.org_id = ${ctx.org.id} and pp.user_id = c.user_id
    group by rollup(c.program_id)`)
}

/**
 * 3. Faculty: active members holding a teaching role (the built-in teacher role, or a custom
 * one that logs teaching; owners and admins aren't faculty for holding everything), with their qualification, terms and experience (years before joining plus
 * years since, from their staff details).
 */
async function faculty(ctx: Scope, year: Year) {
  const [row] = await getDb().execute<Record<string, unknown>>(raw`
    with f as (
      select m.user_id, m.profile
      from org_members m
      where m.org_id = ${ctx.org.id} and m.status = 'active'
        and exists (
          select 1 from role_assignments ra join org_roles r on r.id = ra.role_id
          where ra.org_id = m.org_id and ra.user_id = m.user_id
            and (r.system_key = 'teacher' or (r.system_key is null and r.permissions ? 'teaching.log'))
        )
    ),
    x as (
      select profile->>'qualification' as q, profile->>'employment' as terms,
        case when coalesce(profile->>'priorYears', '') ~ '^[0-9]+$'
               or coalesce(profile->>'joinedOn', '') ~ '^[0-9]{4}-'
          then coalesce(nullif(profile->>'priorYears', '')::int, 0)
            + case when coalesce(profile->>'joinedOn', '') ~ '^[0-9]{4}-'
                then greatest(0, extract(year from age(${year.endsOn}::date, (profile->>'joinedOn')::date))::int)
                else 0 end
        end as experience
      from f
    )
    select count(*)::int as faculty,
      count(*) filter (where q = 'phd')::int as phd,
      count(*) filter (where q = 'pg')::int as pg,
      count(*) filter (where q = 'ug')::int as ug,
      count(*) filter (where q = 'other')::int as other_qualification,
      count(*) filter (where coalesce(q, '') = '')::int as qualification_not_given,
      count(*) filter (where terms = 'regular')::int as regular,
      count(*) filter (where terms = 'contract')::int as contract,
      count(*) filter (where coalesce(terms, '') = '')::int as terms_not_given,
      round(avg(experience), 1)::float8 as average_experience
    from x`)
  return row ?? {}
}

/**
 * 4. Results: of the students who sat published exams this year (the college's own, and its
 * university's when affiliated), how many passed everything they sat. A paper passes at its pass
 * marks and not absent; a university course at its external and total pass marks.
 */
async function results(ctx: Scope, year: Year, programIds: Set<string>) {
  return getDb().execute<Record<string, unknown>>(raw`
    with prog as ${programMap(ctx, programIds)},
    belongs as (
      select e.user_id, prog.program_id
      from enrolments e join prog on prog.group_id = e.group_id
      where e.org_id = ${ctx.org.id} and e.year_id = ${year.id}
    ),
    sat as (
      select m.user_id, (not m.absent and m.marks is not null and m.marks >= p.pass_marks) as passed
      from exam_marks m
      join exam_papers p on p.id = m.paper_id
      join term_exams t on t.id = p.exam_id
      where t.org_id = ${ctx.org.id} and t.year_id = ${year.id} and t.published_at is not null
      union all
      select um.student_id, (not um.absent
          and coalesce(um.external, 0) >= coalesce(sc.pass_external, 0)
          and coalesce(um.internal, 0) + coalesce(um.external, 0) >= coalesce(sc.pass_total, 0))
      from university_marks um
      join university_exams ue on ue.id = um.exam_id
      join syllabus_courses sc on sc.program_id = ue.program_id
        and sc.semester = ue.semester and sc.subject_id = um.subject_id
      where um.college_id = ${ctx.org.id} and ue.published_at is not null
        and ue.starts_on >= ${year.startsOn} and ue.starts_on <= ${year.endsOn}
    ),
    per as (
      select b.program_id, s.user_id, bool_and(s.passed) as passed
      from sat s join belongs b on b.user_id = s.user_id
      group by b.program_id, s.user_id
    )
    select program_id::text, grouping(program_id)::int as total_row,
      count(*)::int as appeared,
      count(*) filter (where passed)::int as passed
    from per group by rollup(program_id)`)
}

/** What a table can't count yet, each with where it's fixed. */
async function missing(
  ctx: OrgContext,
  year: Year,
  programIds: Set<string>,
  state: string
) {
  const [row] = await getDb().execute<Record<string, unknown>>(raw`
    with prog as ${programMap(ctx, programIds)}
    select
      (select count(*)::int from enrolments e join prog on prog.group_id = e.group_id
        left join student_records r on r.org_id = e.org_id and r.user_id = e.user_id
        where e.org_id = ${ctx.org.id} and e.year_id = ${year.id}
          and coalesce(r.category, '') = '') as no_category,
      (select count(*)::int from enrolments e join prog on prog.group_id = e.group_id
        left join student_records r on r.org_id = e.org_id and r.user_id = e.user_id
        where e.org_id = ${ctx.org.id} and e.year_id = ${year.id}
          and coalesce(r.home_state, '') = '') as no_home_state,
      (select count(*)::int from enrolments e
        where e.org_id = ${ctx.org.id} and e.year_id = ${year.id}
          and e.group_id not in (select group_id from prog)) as outside_programs,
      (select count(*)::int from accreditation_programs ap
        where ap.org_id = ${ctx.org.id} and not exists (
          select 1 from program_intakes i where i.group_id = ap.group_id and i.year_id = ${year.id})) as no_intake`)
  return {
    noState: state === "",
    noPrograms: programIds.size === 0,
    noCategory: n(row?.no_category),
    noHomeState: n(row?.no_home_state),
    outsidePrograms: n(row?.outside_programs),
    noIntake: n(row?.no_intake),
  }
}

/** The NIRF tables for a year (the current one unless another is asked for). */
export async function nirfTables(slug: string, user: User, yearId?: string) {
  const { ctx, can } = await accreditationContext(slug, user)
  const years = await yearsOf(ctx)
  const year = yearId
    ? years.find((y) => y.id === yearId)
    : (years.find((y) => y.isCurrent) ?? years[0])
  if (yearId && !year) throw notFound("No such academic year here.")
  if (!year) return { can, years, year: null } as const
  const programs = await programsOf(ctx)
  const programIds = new Set(programs.map((p) => p.groupId))
  const { state } = readAccreditationSettings(ctx.org.moduleSettings)
  const intakes = await getDb().execute<{
    group_id: string
    sanctioned: number
  }>(raw`
    select group_id::text, sanctioned from program_intakes
    where year_id = ${year.id} and group_id = any(${raw.param([...programIds])}::uuid[])`)
  const [str, out, fac, res, gaps] = await Promise.all(
    programIds.size
      ? [
          strength(ctx, year, programIds, state),
          outcomes(ctx, year, programIds),
          faculty(ctx, year),
          results(ctx, year, programIds),
          missing(ctx, year, programIds, state),
        ]
      : [[], [], faculty(ctx, year), [], missing(ctx, year, programIds, state)]
  )
  const info = new Map(
    programs.map((p) => [
      p.groupId,
      {
        name: pathName(ctx, p.groupId),
        level: LEVEL_LABEL[p.level],
        years: p.durationYears,
      },
    ])
  )
  const sanctioned = new Map(intakes.map((i) => [i.group_id, n(i.sanctioned)]))
  const label = (r: Record<string, unknown>) =>
    n(r.total_row) === 1
      ? { program: "All programs", level: "", total: true }
      : {
          program: info.get(String(r.program_id))?.name ?? "",
          level: info.get(String(r.program_id))?.level ?? "",
          total: false,
        }
  const sortRows = <T extends { total: boolean; program: string }>(rows: T[]) =>
    rows.sort((a, b) =>
      a.total === b.total
        ? a.program.localeCompare(b.program)
        : a.total
          ? 1
          : -1
    )
  const students = n(str.find((r) => n(r.total_row) === 1)?.students)
  const facultyCount = n(fac.faculty)
  // Research and professional practice, from verified research records (when kept here).
  const research = ctx.modules.has("research")
    ? await researchFigures(ctx.org.id, year.startsOn)
    : null
  return {
    can,
    years,
    year: { id: year.id, name: year.name },
    state,
    strength: sortRows(
      str.map((r) => ({
        ...label(r),
        sanctioned:
          n(r.total_row) === 1
            ? [...sanctioned.values()].reduce((a, b) => a + b, 0)
            : (sanctioned.get(String(r.program_id)) ?? null),
        students: n(r.students),
        male: n(r.male),
        female: n(r.female),
        otherGender: n(r.other_gender),
        withinState: n(r.within_state),
        otherStates: n(r.other_states),
        outsideIndia: n(r.outside_india),
        stateNotGiven: n(r.state_not_given),
        sociallyChallenged: n(r.socially_challenged),
        sc: n(r.sc),
        st: n(r.st),
        obc: n(r.obc),
        ews: n(r.ews),
        general: n(r.general),
        categoryNotGiven: n(r.category_not_given),
      }))
    ),
    outcomes: sortRows(
      out.map((r) => ({
        ...label(r),
        admitted: n(r.admitted),
        inTime: n(r.in_time),
        inTimePercent: share(n(r.in_time), n(r.admitted)),
        placed: n(r.placed),
        medianCtc:
          r.median_ctc === null
            ? null
            : Math.round(n(r.median_ctc) * 100) / 100,
        higherStudies: n(r.higher_studies),
      }))
    ),
    faculty: {
      faculty: facultyCount,
      phd: n(fac.phd),
      phdPercent: share(n(fac.phd), facultyCount),
      pg: n(fac.pg),
      ug: n(fac.ug),
      otherQualification: n(fac.other_qualification),
      qualificationNotGiven: n(fac.qualification_not_given),
      regular: n(fac.regular),
      contract: n(fac.contract),
      termsNotGiven: n(fac.terms_not_given),
      averageExperience:
        fac.average_experience === null || fac.average_experience === undefined
          ? null
          : n(fac.average_experience),
      students,
      studentsPerFaculty: studentsPerFaculty(students, facultyCount),
    },
    results: sortRows(
      res.map((r) => ({
        ...label(r),
        appeared: n(r.appeared),
        passed: n(r.passed),
        passPercent: share(n(r.passed), n(r.appeared)),
      }))
    ),
    research: research && researchRows(research, facultyCount),
    /** The raw research counts, for the NAAC metrics. */
    researchCounts: research,
    missing: { ...gaps, noQualification: n(fac.qualification_not_given) },
  }
}

/** One NIRF table as CSV: cells quoted and never read as a formula. */
export async function nirfCsv(
  slug: string,
  user: User,
  table: "strength" | "outcomes" | "faculty" | "results" | "research",
  yearId?: string
) {
  const t = await nirfTables(slug, user, yearId)
  if (!t.year) throw notFound("Add an academic year first.")
  const cell = (v: unknown) => {
    let text = v === null || v === undefined ? "" : String(v)
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`
    return `"${text.replaceAll('"', '""')}"`
  }
  const lines: unknown[][] =
    table === "research"
      ? [
          ["Figure", "Value", "Detail"],
          ...(t.research?.rows ?? []).map((r) => [r.label, r.value, r.detail]),
        ]
      : table === "strength"
        ? [
            [
              "Program",
              "Level",
              "Sanctioned intake",
              "Students",
              "Male",
              "Female",
              "Other or not given",
              `Within ${t.state || "the state"}`,
              "Other states",
              "Outside India",
              "State not given",
              "Socially challenged (SC, ST, OBC)",
              "SC",
              "ST",
              "OBC",
              "EWS",
              "General",
              "Category not given",
            ],
            ...t.strength.map((r) => [
              r.program,
              r.level,
              r.sanctioned,
              r.students,
              r.male,
              r.female,
              r.otherGender,
              r.withinState,
              r.otherStates,
              r.outsideIndia,
              r.stateNotGiven,
              r.sociallyChallenged,
              r.sc,
              r.st,
              r.obc,
              r.ews,
              r.general,
              r.categoryNotGiven,
            ]),
          ]
        : table === "outcomes"
          ? [
              [
                "Program",
                "Level",
                "Admitted in the first year",
                "Graduated in the stipulated time",
                "In time (%)",
                "Placed",
                "Median package of the placed (LPA, CTC offered)",
                "Higher studies",
              ],
              ...t.outcomes.map((r) => [
                r.program,
                r.level,
                r.admitted,
                r.inTime,
                r.inTimePercent,
                r.placed,
                r.medianCtc,
                r.higherStudies,
              ]),
            ]
          : table === "faculty"
            ? [
                [
                  "Faculty",
                  "With PhD",
                  "PhD (%)",
                  "Postgraduate",
                  "Graduate",
                  "Other",
                  "Qualification not given",
                  "Regular",
                  "Contract",
                  "Terms not given",
                  "Average experience (years)",
                  "Students",
                  "Students per faculty",
                ],
                [
                  t.faculty.faculty,
                  t.faculty.phd,
                  t.faculty.phdPercent,
                  t.faculty.pg,
                  t.faculty.ug,
                  t.faculty.otherQualification,
                  t.faculty.qualificationNotGiven,
                  t.faculty.regular,
                  t.faculty.contract,
                  t.faculty.termsNotGiven,
                  t.faculty.averageExperience,
                  t.faculty.students,
                  t.faculty.studentsPerFaculty,
                ],
              ]
            : [
                [
                  "Program",
                  "Level",
                  "Appeared",
                  "Passed everything",
                  "Pass (%)",
                ],
                ...t.results.map((r) => [
                  r.program,
                  r.level,
                  r.appeared,
                  r.passed,
                  r.passPercent,
                ]),
              ]
  const name = `nirf-${table}-${t.year.name}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
  return {
    filename: `${name}.csv`,
    body: lines.map((l) => l.map(cell).join(",")).join("\r\n") + "\r\n",
  }
}

const rupees = (v: number) => `₹${Math.round(v).toLocaleString("en-IN")}`
const span = (from: string | number, to: string | number) => `${from} to ${to}`

/** NIRF's research and professional practice for the year, as rows of a small table. */
function researchRows(
  r: Awaited<ReturnType<typeof researchFigures>>,
  faculty: number
) {
  const years = span(r.windows.nirf.years[0]!, r.windows.nirf.years.at(-1)!)
  const fys = span(r.windows.nirf.fys[0]!, r.windows.nirf.fys.at(-1)!)
  const perYear = (total: number) =>
    faculty > 0 ? rupees(total / 3 / faculty) : "—"
  return {
    years,
    fys,
    rows: [
      {
        key: "publications",
        label: "Publications (journal and conference)",
        value: String(r.publications),
        detail: `${studentsPerFaculty(r.publications, faculty) ?? "—"} per faculty member, ${years}`,
      },
      {
        key: "citations",
        label: "Citations of those publications",
        value: String(r.citations),
        detail:
          r.publications > 0
            ? `${Math.round((r.citations / r.publications) * 10) / 10} per publication`
            : "No publications",
      },
      {
        key: "patents",
        label: "Patents published and granted",
        value: `${r.patentsPublished} published, ${r.patentsGranted} granted`,
        detail: years,
      },
      {
        key: "funding",
        label: "Research funding received",
        value: rupees(r.funding3),
        detail: `${perYear(r.funding3)} a year per faculty member, ${fys}`,
      },
      {
        key: "consultancy",
        label: "Consultancy received",
        value: rupees(r.consultancy3),
        detail: `${perYear(r.consultancy3)} a year per faculty member, ${fys}`,
      },
    ],
  }
}

/**
 * A college's NIRF figures for its own current academic year, for its university's Oversight
 * (the owner's decision, 4 December 2026: every affiliated college, totals only): students,
 * faculty and those with a PhD, students per faculty, the graduating batch in time, and the pass
 * percentage. Without programs marked, students are the year's enrolments and the program-based
 * figures are null. Read without a membership there: callers check the affiliation.
 */
export async function collegeNirf(orgId: string) {
  const db = getDb()
  const [groups, [year], programs, [org]] = await Promise.all([
    db.select().from(orgGroups).where(sql.eq(orgGroups.orgId, orgId)),
    db
      .select()
      .from(academicYears)
      .where(sql.eq(academicYears.orgId, orgId))
      .orderBy(
        sql.desc(academicYears.isCurrent),
        sql.desc(academicYears.startsOn)
      )
      .limit(1),
    db
      .select({ groupId: accreditationPrograms.groupId })
      .from(accreditationPrograms)
      .where(sql.eq(accreditationPrograms.orgId, orgId)),
    db
      .select({ moduleSettings: organizations.moduleSettings })
      .from(organizations)
      .where(sql.eq(organizations.id, orgId)),
  ])
  const scope: Scope = { org: { id: orgId }, groups }
  if (!year) return null
  const programIds = new Set(programs.map((p) => p.groupId))
  const fac = await faculty(scope, year)
  const faculty_ = n(fac.faculty)
  const phd = n(fac.phd)
  if (programIds.size === 0) {
    const [row] = await db.execute<{ students: number }>(raw`
      select count(*)::int as students from enrolments
      where org_id = ${orgId} and year_id = ${year.id} and status in ('active', 'graduated')`)
    const students = n(row?.students)
    return {
      year: year.name,
      programs: 0,
      students,
      faculty: faculty_,
      phd,
      perFaculty: studentsPerFaculty(students, faculty_),
      graduating: null,
      inTime: null,
      appeared: null,
      passed: null,
    }
  }
  const { state } = readAccreditationSettings(org?.moduleSettings)
  const [str, out, res] = await Promise.all([
    strength(scope, year, programIds, state),
    outcomes(scope, year, programIds),
    results(scope, year, programIds),
  ])
  const total = (rows: Record<string, unknown>[]) =>
    rows.find((r) => n(r.total_row) === 1)
  const students = n(total(str)?.students)
  return {
    year: year.name,
    programs: programIds.size,
    students,
    faculty: faculty_,
    phd,
    perFaculty: studentsPerFaculty(students, faculty_),
    graduating: n(total(out)?.admitted),
    inTime: n(total(out)?.in_time),
    appeared: n(total(res)?.appeared),
    passed: n(total(res)?.passed),
  }
}
