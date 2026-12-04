import { getDb, sql, type User } from "@workspace/db"
import {
  demandRatio,
  MIN_RESPONSES,
  share,
  studentsPerFaculty,
} from "@workspace/judge"

import { alumniCounts } from "@/features/alumni/figures"
import { classOutcomes } from "@/features/classes/server"
import { notFound } from "@/lib/api/route"

import { nirfTables } from "./figures"
import { accreditationContext, programsOf } from "./server"

/*
 * NAAC's quantitative metrics for an academic year, from the same data as the NIRF tables plus
 * admissions, attendance, feedback rounds and course outcomes. Each metric names the number it
 * had in NAAC's 2017 manual, as colleges still know them by it; the binary and graded framework
 * announced in 2025 hasn't published its own.
 */

const { sql: raw } = { sql: sql.sql }
const n = (v: unknown) => Number(v ?? 0)

export interface Metric {
  key: string
  /** The number it had in NAAC's 2017 manual. */
  ref: string
  label: string
  value: string
  detail: string
  how: string
}

const pct = (v: number | null) => (v === null ? "—" : `${v}%`)

export async function naacMetrics(slug: string, user: User, yearId?: string) {
  const t = await nirfTables(slug, user, yearId)
  if (!t.year || !("strength" in t))
    return { can: t.can, years: t.years, year: null } as const
  const { ctx } = await accreditationContext(slug, user)
  const db = getDb()
  const [[year], programs] = await Promise.all([
    db.execute<{ starts_on: string; ends_on: string }>(raw`
      select starts_on, ends_on from academic_years where id = ${t.year.id} and org_id = ${ctx.org.id}`),
    programsOf(ctx),
  ])
  if (!year) throw notFound("No such academic year here.")
  const [[admitted], [applications], [attendance], rounds, coGroups] =
    await Promise.all([
      // Admitted this year: records whose admission falls in it, and how many to reserved seats.
      db.execute<Record<string, unknown>>(raw`
      select count(*)::int as admitted,
        count(*) filter (where category in ('sc', 'st', 'obc', 'ews'))::int as reserved,
        count(*) filter (where category = '')::int as category_not_given
      from student_records
      where org_id = ${ctx.org.id}
        and admitted_on >= ${year.starts_on} and admitted_on <= ${year.ends_on}`),
      db.execute<Record<string, unknown>>(raw`
      select count(*)::int as applications from admission_applications
      where org_id = ${ctx.org.id} and year_id = ${t.year.id}`),
      // Attendance marked in the year's classes and registers; excused isn't counted either way.
      db.execute<Record<string, unknown>>(raw`
      select count(*) filter (where a.status in ('present', 'late'))::int as present,
        count(*) filter (where a.status <> 'excused')::int as counted
      from attendance a join teaching_sessions s on s.id = a.session_id
      where s.org_id = ${ctx.org.id} and s.day >= ${year.starts_on} and s.day <= ${year.ends_on}`),
      // Feedback rounds opened in the year: each one's answers and its average rating, never one
      // below the round's minimum of answers.
      db.execute<Record<string, unknown>>(raw`
      select r.id, r.title,
        (select count(*)::int from feedback_responses fr where fr.round_id = r.id) as responses,
        (select avg(v.value::text::numeric)::float8 from feedback_responses fr,
           jsonb_each(fr.answers) v
         where fr.round_id = r.id and jsonb_typeof(v.value) = 'number') as average
      from feedback_rounds r
      where r.org_id = ${ctx.org.id}
        and r.opens_at >= ${year.starts_on}::date and r.opens_at < ${year.ends_on}::date + 1`),
      db.execute<{ group_id: string }>(raw`
      select distinct group_id::text from course_outcomes where org_id = ${ctx.org.id}`),
    ])
  // CO and PO attainment, class by class, through the Outcomes report (as the person reading,
  // so a class whose grades they may not see is left out and counted).
  const attained: { cos: number; reached: number }[] = []
  const poLevels = new Map<string, { code: string; levels: number[] }>()
  let notSeen = 0
  for (const { group_id } of coGroups) {
    const report = await classOutcomes(slug, user, group_id).catch(() => null)
    if (!report) {
      notSeen++
      continue
    }
    attained.push({
      cos: report.outcomes.length,
      reached: report.outcomes.filter((o) => (o.level ?? 0) >= 2).length,
    })
    for (const po of report.programOutcomes) {
      if (po.attainment === null) continue
      const at = poLevels.get(po.id) ?? { code: po.code, levels: [] }
      at.levels.push(po.attainment)
      poLevels.set(po.id, at)
    }
  }
  const sanctioned = t.strength.find((r) => r.total)?.sanctioned ?? 0
  const all = <T extends { total: boolean }>(rows: T[]) =>
    rows.find((r) => r.total)
  const out = all(t.outcomes)
  const res = all(t.results)
  const fullTime = t.faculty.regular > 0 ? t.faculty.regular : t.faculty.faculty
  const shown = rounds.filter((r) => n(r.responses) >= MIN_RESPONSES)
  const answers = shown.reduce((s, r) => s + n(r.responses), 0)
  const satisfaction = answers
    ? Math.round(
        (shown.reduce((s, r) => s + n(r.average) * n(r.responses), 0) /
          answers) *
          10
      ) / 10
    : null
  const cos = attained.reduce((s, a) => s + a.cos, 0)
  const reached = attained.reduce((s, a) => s + a.reached, 0)
  const pos = [...poLevels.values()]
    .map((p) => ({
      code: p.code,
      average:
        Math.round(
          (p.levels.reduce((a, b) => a + b, 0) / p.levels.length) * 100
        ) / 100,
    }))
    .sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }))
  const metrics: Metric[] = [
    {
      key: "enrolment",
      ref: "2.1.1",
      label: "Enrolment against sanctioned seats",
      value: pct(share(n(admitted?.admitted), sanctioned)),
      detail: `${n(admitted?.admitted)} admitted, ${sanctioned} sanctioned`,
      how: `Students whose admission date falls in ${t.year.name}, against the programs' sanctioned intake for it.`,
    },
    {
      key: "demand",
      ref: "2.1.1",
      label: "Applications per seat",
      value: String(
        demandRatio(n(applications?.applications), sanctioned) ?? "—"
      ),
      detail: `${n(applications?.applications)} applications`,
      how: `Applications under Admissions for ${t.year.name}, per sanctioned seat.`,
    },
    {
      key: "reserved",
      ref: "2.1.2",
      label: "Admitted to reserved categories",
      value: pct(share(n(admitted?.reserved), n(admitted?.admitted))),
      detail: `${n(admitted?.reserved)} of ${n(admitted?.admitted)} (SC, ST, OBC, EWS)${n(admitted?.category_not_given) ? `; ${n(admitted?.category_not_given)} without a category` : ""}`,
      how: "Of the students admitted this year, those whose record gives a reserved category.",
    },
    {
      key: "ratio",
      ref: "2.2.2",
      label: "Students per full-time teacher",
      value: String(studentsPerFaculty(t.faculty.students, fullTime) ?? "—"),
      detail: `${t.faculty.students} students, ${fullTime} full-time ${fullTime === 1 ? "teacher" : "teachers"}`,
      how:
        t.faculty.regular > 0
          ? "Enrolled students per faculty member on regular terms."
          : "Enrolled students per faculty member (nobody's terms are given, so every teacher counts).",
    },
    {
      key: "phd",
      ref: "2.4.2",
      label: "Full-time teachers with a PhD",
      value: pct(t.faculty.phdPercent),
      detail: `${t.faculty.phd} of ${t.faculty.faculty}`,
      how: "From the highest qualification in each teacher's staff details.",
    },
    {
      key: "experience",
      ref: "2.4.3",
      label: "Average teaching experience",
      value:
        t.faculty.averageExperience === null
          ? "—"
          : `${t.faculty.averageExperience} years`,
      detail: `${t.faculty.faculty} ${t.faculty.faculty === 1 ? "teacher" : "teachers"}`,
      how: "Years before joining plus years since, from staff details.",
    },
    {
      key: "pass",
      ref: "2.6.3",
      label: "Pass percentage",
      value: pct(res?.passPercent ?? null),
      detail: res
        ? `${res.passed} of ${res.appeared} passed everything`
        : "No published results",
      how: "Of the students who sat the year's published exams, those who passed every paper.",
    },
    {
      key: "attendance",
      ref: "—",
      label: "Average attendance",
      value: pct(share(n(attendance?.present), n(attendance?.counted))),
      detail: `${n(attendance?.counted)} marks`,
      how: "Present or late, of every mark taken this year in classes and registers; excused isn't counted.",
    },
    {
      key: "placement",
      ref: "5.2.1",
      label: "Placement of the outgoing batch",
      value: pct(out ? share(out.placed, out.admitted) : null),
      detail: out
        ? `${out.placed} of ${out.admitted}`
        : "No batch due this year",
      how: "Of the batch due to graduate this year, those with a full-time offer standing.",
    },
    {
      key: "progression",
      ref: "5.2.2",
      label: "Progression to higher education",
      value: pct(out ? share(out.higherStudies, out.admitted) : null),
      detail: out
        ? `${out.higherStudies} of ${out.admitted}`
        : "No batch due this year",
      how: "Of the same batch, those whose placement profile says higher studies.",
    },
    {
      key: "outcomes",
      ref: "2.6.2",
      label: "Course outcomes reaching level 2 or more",
      value: pct(share(reached, cos)),
      detail: [
        cos > 0
          ? `${reached} of ${cos} COs in ${attained.length} ${attained.length === 1 ? "class" : "classes"}`
          : notSeen
            ? ""
            : "No course outcomes set in any class",
        notSeen
          ? `${notSeen} ${notSeen === 1 ? "class" : "classes"} whose grades you may not see left out`
          : "",
      ]
        .filter(Boolean)
        .join("; "),
      how: "From each class's Outcomes report, as its attainment rules set the levels.",
    },
    {
      key: "satisfaction",
      ref: "2.7.1",
      label: "Student satisfaction",
      value: satisfaction === null ? "—" : `${satisfaction} / 5`,
      detail: `${answers} answers in ${shown.length} feedback ${shown.length === 1 ? "round" : "rounds"}`,
      how: `The average rating in feedback rounds opened this year; a round with fewer than ${MIN_RESPONSES} answers isn't counted.`,
    },
  ]
  // Criterion 3, from verified research records (when the Research module is on).
  const r = t.researchCounts
  if (r) {
    const teachers = t.faculty.faculty
    const per = (count: number) =>
      teachers > 0 ? String(Math.round((count / teachers) * 100) / 100) : "—"
    const years = `${r.windows.naac.years[0]} to ${r.windows.naac.years.at(-1)}`
    const fys = `${r.windows.naac.fys[0]} to ${r.windows.naac.fys.at(-1)}`
    const rupees = (v: number) => `₹${Math.round(v).toLocaleString("en-IN")}`
    metrics.push(
      {
        key: "research_papers",
        ref: "Criterion 3",
        label: "Papers in UGC CARE journals per teacher",
        value: per(r.ugcPapers),
        detail: `${r.ugcPapers} ${r.ugcPapers === 1 ? "paper" : "papers"}, ${years}`,
        how: "Verified journal articles marked as in UGC CARE, by the year on them, per teacher.",
      },
      {
        key: "research_books",
        ref: "Criterion 3",
        label: "Books, chapters and proceedings per teacher",
        value: per(r.booksChapters),
        detail: `${r.booksChapters} of them, ${years}`,
        how: "Verified books, book chapters and conference papers, by the year on them, per teacher.",
      },
      {
        key: "research_projects",
        ref: "Criterion 3",
        label: "Funded research projects per teacher",
        value: per(r.projects),
        detail: `${r.projects} projects started, ${rupees(r.funding5)} received in ${fys}`,
        how: "Verified funded projects by the year they started; grants by the financial year received.",
      },
      {
        key: "research_phd",
        ref: "Criterion 3",
        label: "PhD scholars registered per guide",
        value:
          r.guides > 0
            ? String(Math.round((r.phdRegistered / r.guides) * 100) / 100)
            : "—",
        detail: `${r.phdRegistered} registered, ${r.phdAwarded} awarded, ${r.guides} ${r.guides === 1 ? "guide" : "guides"}, ${years}`,
        how: "Verified PhD scholars by the date registered, per teacher guiding any.",
      },
      {
        key: "research_consultancy",
        ref: "Criterion 3",
        label: "Consultancy received",
        value: rupees(r.consultancy5),
        detail: fys,
        how: "Money received from verified consultancy, by financial year.",
      }
    )
  }
  // Criterion 5.4, alumni engagement (when the Alumni module is on).
  if (ctx.modules.has("alumni")) {
    const a = await alumniCounts(ctx.org.id, year.starts_on, year.ends_on)
    metrics.push(
      {
        key: "alumni_in_touch",
        ref: "5.4",
        label: "Alumni in touch",
        value:
          a.total > 0 ? `${Math.round((a.inTouch / a.total) * 100)}%` : "—",
        detail: `${a.inTouch} of ${a.total} alumni updated their profile in the last year`,
        how: "Alumni in the register who updated their own alumni profile in the last 365 days.",
      },
      {
        key: "alumni_events",
        ref: "5.4",
        label: "Alumni events",
        value: String(a.events),
        detail: "Held in the year",
        how: "Alumni events posted by the alumni office, by the day they start.",
      },
      {
        key: "alumni_jobs",
        ref: "5.4",
        label: "Jobs and internships posted by alumni",
        value: String(a.jobs),
        detail: "Posted in the year",
        how: "Job and internship posts by people in the alumni register, not hidden.",
      }
    )
  }
  return {
    can: t.can,
    years: t.years,
    year: t.year,
    metrics,
    programOutcomes: pos,
    programs: programs.length,
  }
}

/** The metrics as CSV. */
export async function naacCsv(slug: string, user: User, yearId?: string) {
  const m = await naacMetrics(slug, user, yearId)
  if (!m.year || !("metrics" in m))
    throw notFound("Add an academic year first.")
  const cell = (v: unknown) => {
    let text = v === null || v === undefined ? "" : String(v)
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`
    return `"${text.replaceAll('"', '""')}"`
  }
  const lines: unknown[][] = [
    [
      "Metric (NAAC 2017 number)",
      "Metric",
      "Value",
      "From",
      "How it's counted",
    ],
    ...m.metrics.map((x) => [x.ref, x.label, x.value, x.detail, x.how]),
    [],
    ["Program outcome", "Average attainment (0 to 3)"],
    ...m.programOutcomes.map((p) => [p.code, p.average]),
  ]
  return {
    filename: `naac-${m.year.name}.csv`
      .toLowerCase()
      .replace(/[^a-z0-9.]+/g, "-"),
    body: lines.map((l) => l.map(cell).join(",")).join("\r\n") + "\r\n",
  }
}
