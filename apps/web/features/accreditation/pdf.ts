import { lakh } from "@workspace/judge"
import type { User } from "@workspace/db"

import { pdfBrand } from "@/features/orgs/pdf-brand"
import {
  COLORS,
  embedBrand,
  footers,
  letterhead,
  mm,
  newDocument,
  Writer,
} from "@/lib/pdf/document"
import { notFound } from "@/lib/api/route"

import { nirfTables } from "./figures"
import { naacMetrics } from "./naac"
import { accreditationContext } from "./server"

/*
 * The year's NIRF and NAAC data as one PDF: what's missing, the four NIRF tables, the NAAC
 * metrics and program outcome attainment, each with how it's counted. Made by a background job
 * (`accreditation.pdf`), as the reader, so it holds exactly what their page shows.
 */

const pct = (v: number | null) => (v === null ? "–" : `${v}%`)
const num = (v: number | null | undefined) =>
  v === null || v === undefined ? "–" : String(v)

export async function packPdf(slug: string, user: User, yearId?: string) {
  const { ctx } = await accreditationContext(slug, user)
  const [t, naac] = await Promise.all([
    nirfTables(slug, user, yearId),
    naacMetrics(slug, user, yearId),
  ])
  if (!t.year || !("strength" in t) || !naac.year || !("metrics" in naac))
    throw notFound("Add an academic year first.")
  const m = { metrics: naac.metrics!, programOutcomes: naac.programOutcomes! }
  const { doc, fonts } = await newDocument({
    title: `NIRF and NAAC data, ${t.year.name}: ${ctx.org.name}`,
    author: ctx.org.name,
  })
  const w = new Writer(doc, fonts, { margin: mm(16) })
  letterhead(
    w,
    ctx.org.name,
    `NIRF and NAAC data, ${t.year.name}`,
    "GretLab's own figures, laid out as NIRF and NAAC ask for them. Check them before filing.",
    await embedBrand(doc, await pdfBrand(slug))
  )
  const heading = (text: string, how: string) => {
    w.gap(10)
    w.ensure(60)
    w.text(text, { bold: true, size: 12 })
    w.gap(2)
    w.text(how, { size: 8, color: COLORS.body })
    w.gap(6)
  }

  const gaps = t.missing
  const missing = [
    gaps.noPrograms && "No programs are marked yet.",
    gaps.noState && "The institution's state isn't set.",
    gaps.noIntake &&
      `${gaps.noIntake} programs have no sanctioned intake for the year.`,
    gaps.noCategory &&
      `${gaps.noCategory} students have no category on their record.`,
    gaps.noHomeState &&
      `${gaps.noHomeState} students have no home state on their record.`,
    gaps.outsidePrograms &&
      `${gaps.outsidePrograms} enrolled students are in classes outside every program.`,
    gaps.noQualification &&
      `${gaps.noQualification} faculty members have no qualification given.`,
  ].filter((x): x is string => typeof x === "string")
  if (missing.length) {
    heading("What's missing", "What these figures can't count yet.")
    for (const line of missing) w.text(`• ${line}`, { size: 9 })
  }

  heading(
    "Sanctioned and total student strength",
    `Students enrolled in ${t.year.name} (active or graduated), by program; seats: the sanctioned intake. In state: from ${t.state || "the institution's state (not set)"}. SC/ST/OBC: socially challenged.`
  )
  w.table(
    [
      { label: "Program", width: 2.4 },
      { label: "Seats", width: 1, align: "right" },
      { label: "Students", width: 1.2, align: "right" },
      { label: "Male", width: 1, align: "right" },
      { label: "Female", width: 1, align: "right" },
      { label: "In state", width: 1.1, align: "right" },
      { label: "Other states", width: 1.7, align: "right" },
      { label: "Abroad", width: 1, align: "right" },
      { label: "SC/ST/OBC", width: 1.5, align: "right" },
      { label: "EWS", width: 0.9, align: "right" },
    ],
    t.strength.map((r) => ({
      bold: r.total,
      shade: r.total,
      cells: [
        r.program,
        num(r.sanctioned),
        String(r.students),
        String(r.male),
        String(r.female),
        String(r.withinState),
        String(r.otherStates),
        String(r.outsideIndia),
        String(r.sociallyChallenged),
        String(r.ews),
      ],
    })),
    { size: 8 }
  )

  heading(
    "Graduation outcomes",
    `The batch due to graduate at the end of ${t.year.name}. In time: by admission plus the program's years (and half a year). Median: of the CTC offered to those placed.`
  )
  w.table(
    [
      { label: "Program", width: 3 },
      { label: "Admitted", width: 1.2, align: "right" },
      { label: "In time", width: 1.2, align: "right" },
      { label: "In time %", width: 1.2, align: "right" },
      { label: "Placed", width: 1.1, align: "right" },
      { label: "Median", width: 1.4, align: "right" },
      { label: "Higher studies", width: 1.9, align: "right" },
    ],
    t.outcomes.map((r) => ({
      bold: r.total,
      shade: r.total,
      cells: [
        r.program,
        String(r.admitted),
        String(r.inTime),
        pct(r.inTimePercent),
        String(r.placed),
        r.medianCtc === null ? "–" : lakh(r.medianCtc),
        String(r.higherStudies),
      ],
    })),
    { size: 8 }
  )

  heading(
    "Faculty",
    "Active members holding a teaching role; qualification, terms and experience from their staff details."
  )
  const f = t.faculty
  w.facts([
    ["Faculty", `${f.faculty} (${f.regular} regular, ${f.contract} contract)`],
    ["With PhD", `${f.phd} (${pct(f.phdPercent)})`],
    ["Students per faculty", num(f.studentsPerFaculty)],
    [
      "Average experience",
      f.averageExperience === null ? "–" : `${f.averageExperience} years`,
    ],
  ])

  heading(
    "Results",
    `Students who sat published exams in ${t.year.name}, and how many passed everything they sat.`
  )
  w.table(
    [
      { label: "Program", width: 3 },
      { label: "Appeared", width: 1.2, align: "right" },
      { label: "Passed everything", width: 1.6, align: "right" },
      { label: "Pass %", width: 1, align: "right" },
    ],
    t.results.map((r) => ({
      bold: r.total,
      shade: r.total,
      cells: [
        r.program,
        String(r.appeared),
        String(r.passed),
        pct(r.passPercent),
      ],
    })),
    { size: 8 }
  )

  if (t.research) {
    heading(
      "Research and professional practice",
      `From verified research records: publications and patents by year (${t.research.years}), money received by financial year (${t.research.fys}).`
    )
    w.table(
      [
        { label: "Figure", width: 3 },
        { label: "Value", width: 2.2, align: "right" },
        { label: "Detail", width: 3.4 },
      ],
      t.research.rows.map((r) => ({ cells: [r.label, r.value, r.detail] })),
      { size: 8 }
    )
  }

  heading(
    "NAAC metrics",
    "Numbers in brackets are the metrics' numbers in NAAC's 2017 manual."
  )
  w.table(
    [
      { label: "Metric", width: 4 },
      { label: "Value", width: 1.3, align: "right" },
      { label: "From", width: 3.2 },
    ],
    m.metrics.map((x) => ({
      cells: [
        `${x.label}${x.ref === "—" ? "" : ` (${x.ref})`}`,
        x.value,
        x.detail,
      ],
    })),
    { size: 8 }
  )
  if (m.programOutcomes.length) {
    heading(
      "Program outcome attainment",
      "Each PO's attainment (0 to 3), averaged over the classes that map course outcomes to it."
    )
    w.table(
      [
        { label: "Program outcome", width: 2 },
        { label: "Average attainment", width: 2, align: "right" },
      ],
      m.programOutcomes.map((p) => ({ cells: [p.code, String(p.average)] })),
      { size: 8 }
    )
  }
  footers(doc, fonts, `${ctx.org.name} · NIRF and NAAC data, ${t.year.name}`)
  return {
    filename: `nirf-naac-${t.year.name}.pdf`
      .toLowerCase()
      .replace(/[^a-z0-9.]+/g, "-"),
    bytes: await doc.save(),
  }
}
