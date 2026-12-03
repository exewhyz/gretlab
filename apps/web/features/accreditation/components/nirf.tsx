"use client"

import { keepPreviousData, useMutation, useQuery } from "@tanstack/react-query"
import { lakh } from "@workspace/judge"
import Link from "next/link"
import { useState, type ReactNode } from "react"

import { Button } from "@workspace/ui/components/button"

import { Figure, Figures } from "@/components/figures"
import { JobProgress } from "@/components/job-progress"
import { SelectInput } from "@/components/form"
import { Card, Loading, Table } from "@/features/admin/components/shell"
import type { nirfTables } from "@/features/accreditation/figures"
import { api } from "@/lib/api/client"
import type { ApiResult } from "@/lib/api/types"
import { orgPages } from "@/lib/paths"

type Data = ApiResult<typeof nirfTables>
type Ready = Extract<Data, { strength: unknown }>

const pct = (v: number | null) => (v === null ? "—" : `${v}%`)

/** Manage › NIRF and NAAC › NIRF: the year's tables, what's missing, and their CSVs. */
export function NirfTab({ slug }: { slug: string }) {
  const [yearId, setYearId] = useState("")
  const { data, error } = useQuery({
    queryKey: ["org", slug, "accreditation", "nirf", yearId],
    queryFn: () =>
      api<Data>(
        `/orgs/${slug}/accreditation/nirf${yearId ? `?year=${yearId}` : ""}`
      ),
    placeholderData: keepPreviousData,
  })
  if (!data) return <Loading error={error} />
  if (!data.year || !("strength" in data))
    return (
      <p className="text-body-sm text-body">
        Add an academic year first, under{" "}
        <Link
          className="text-primary underline-offset-2 hover:underline"
          href={orgPages(slug).manage("/academic-years")}
        >
          Academic years
        </Link>
        .
      </p>
    )
  const d = data as Ready
  const csv = (table: string) =>
    `/api/v1/orgs/${slug}/accreditation/nirf?year=${d.year.id}&format=csv&table=${table}`
  return (
    <div className="grid min-w-0 gap-6 *:min-w-0" data-testid="nirf">
      <div className="flex flex-wrap items-end gap-2">
        <SelectInput
          aria-label="Academic year"
          className="w-full sm:w-48"
          value={d.year.id}
          onChange={(e) => setYearId(e.target.value)}
        >
          {d.years.map((y) => (
            <option key={y.id} value={y.id}>
              {y.name}
            </option>
          ))}
        </SelectInput>
        <p className="text-caption">
          GretLab&apos;s own figures laid out as NIRF asks for them. Check them
          against your records before filing.
        </p>
      </div>
      <Pack slug={slug} yearId={d.year.id} />
      <Missing slug={slug} m={d.missing} />

      <Section
        title="Sanctioned and total student strength"
        how={`Students enrolled in ${d.year.name} (active or graduated), by program. Within the state: from ${d.state || "your state (set it under Programs)"}. Socially challenged: SC, ST and OBC.`}
        csv={csv("strength")}
      >
        <Table
          headers={[
            "Program",
            "Sanctioned",
            "Students",
            "Male",
            "Female",
            "Within state",
            "Other states",
            "Outside India",
            "SC/ST/OBC",
            "EWS",
          ]}
        >
          {d.strength.map((r) => (
            <tr
              key={r.program}
              data-testid="nirf-strength"
              className={r.total ? "font-medium" : undefined}
            >
              <td className="text-ink">
                {r.program}
                {r.level && (
                  <span className="block text-caption">{r.level}</span>
                )}
              </td>
              <td className="tabular-nums">{r.sanctioned ?? "—"}</td>
              <td className="tabular-nums">{r.students}</td>
              <td className="tabular-nums">{r.male}</td>
              <td className="tabular-nums">{r.female}</td>
              <td className="tabular-nums">{r.withinState}</td>
              <td className="tabular-nums">{r.otherStates}</td>
              <td className="tabular-nums">{r.outsideIndia}</td>
              <td className="tabular-nums">{r.sociallyChallenged}</td>
              <td className="tabular-nums">{r.ews}</td>
            </tr>
          ))}
        </Table>
      </Section>

      <Section
        title="Graduation outcomes"
        how={`The batch due to graduate at the end of ${d.year.name}: for a four-year program, those admitted three years before it began. In time: graduated by their admission plus the program's years (and half a year for late results). Placed: a full-time offer standing; the median is of the CTC offered, so check it against salaries actually paid before filing.`}
        csv={csv("outcomes")}
      >
        <Table
          headers={[
            "Program",
            "Admitted",
            "Graduated in time",
            "Placed",
            "Median package",
            "Higher studies",
          ]}
        >
          {d.outcomes.map((r) => (
            <tr
              key={r.program}
              data-testid="nirf-outcomes"
              className={r.total ? "font-medium" : undefined}
            >
              <td className="text-ink">{r.program}</td>
              <td className="tabular-nums">{r.admitted}</td>
              <td className="tabular-nums">
                {r.inTime}
                <span className="block text-caption">
                  {pct(r.inTimePercent)}
                </span>
              </td>
              <td className="tabular-nums">{r.placed}</td>
              <td className="tabular-nums">
                {r.medianCtc === null ? "—" : lakh(r.medianCtc)}
              </td>
              <td className="tabular-nums">{r.higherStudies}</td>
            </tr>
          ))}
        </Table>
      </Section>

      <Section
        title="Faculty"
        how="Active members holding a teaching role, with the qualification, terms and experience in their staff details (experience: years before joining plus years since)."
        csv={csv("faculty")}
      >
        <Figures>
          <Figure
            label="Faculty"
            value={String(d.faculty.faculty)}
            hint={`${d.faculty.regular} regular, ${d.faculty.contract} contract`}
          />
          <Figure
            label="With PhD"
            value={pct(d.faculty.phdPercent)}
            hint={`${d.faculty.phd} of ${d.faculty.faculty}`}
          />
          <Figure
            label="Students per faculty"
            value={
              d.faculty.studentsPerFaculty === null
                ? "—"
                : String(d.faculty.studentsPerFaculty)
            }
            hint={`${d.faculty.students} students`}
          />
          <Figure
            label="Average experience"
            value={
              d.faculty.averageExperience === null
                ? "—"
                : `${d.faculty.averageExperience} years`
            }
          />
        </Figures>
      </Section>

      <Section
        title="Results"
        how={`Students who sat published exams in ${d.year.name} (your own, and your university's when affiliated), and how many passed everything they sat.`}
        csv={csv("results")}
      >
        {d.results.length === 0 ? (
          <p className="text-body-sm text-body">
            No published results this year.
          </p>
        ) : (
          <Table
            headers={["Program", "Appeared", "Passed everything", "Pass %"]}
          >
            {d.results.map((r) => (
              <tr
                key={r.program}
                data-testid="nirf-results"
                className={r.total ? "font-medium" : undefined}
              >
                <td className="text-ink">{r.program}</td>
                <td className="tabular-nums">{r.appeared}</td>
                <td className="tabular-nums">{r.passed}</td>
                <td className="tabular-nums">{pct(r.passPercent)}</td>
              </tr>
            ))}
          </Table>
        )}
      </Section>

      {d.research && (
        <Section
          title="Research and professional practice"
          how={`From verified research records: publications and patents by year (${d.research.years}), money received by financial year (${d.research.fys}).`}
          csv={csv("research")}
        >
          <Table headers={["Figure", "Value", "Detail"]}>
            {d.research.rows.map((r) => (
              <tr key={r.key} data-testid="nirf-research">
                <td className="text-ink">{r.label}</td>
                <td className="tabular-nums">{r.value}</td>
                <td className="text-caption">{r.detail}</td>
              </tr>
            ))}
          </Table>
        </Section>
      )}
    </div>
  )
}

function Section({
  title,
  how,
  csv,
  children,
}: {
  title: string
  how: string
  csv: string
  children: ReactNode
}) {
  return (
    <section className="grid min-w-0 gap-2 *:min-w-0">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-title-sm text-ink">{title}</h2>
        <a
          href={csv}
          download
          className="text-body-sm text-primary underline-offset-2 hover:underline"
        >
          Download CSV
        </a>
      </div>
      <p className="max-w-3xl text-caption">{how}</p>
      {children}
    </section>
  )
}

function Missing({ slug, m }: { slug: string; m: Ready["missing"] }) {
  const pages = orgPages(slug)
  const items: [string, string][] = [
    ...(m.noPrograms
      ? [["No programs yet: mark them under Programs.", ""] as [string, string]]
      : []),
    ...(m.noState
      ? [
          [
            "Your institution's state isn't set (under Programs), so nobody counts as from within it.",
            "",
          ] as [string, string],
        ]
      : []),
    ...(m.noIntake
      ? [
          [
            `${m.noIntake} ${m.noIntake === 1 ? "program has" : "programs have"} no sanctioned intake for this year.`,
            "",
          ] as [string, string],
        ]
      : []),
    ...(m.noCategory
      ? [
          [
            `${m.noCategory} ${m.noCategory === 1 ? "student has" : "students have"} no category on their record.`,
            pages.manage("/students"),
          ] as [string, string],
        ]
      : []),
    ...(m.noHomeState
      ? [
          [
            `${m.noHomeState} ${m.noHomeState === 1 ? "student has" : "students have"} no home state on their record.`,
            pages.manage("/students"),
          ] as [string, string],
        ]
      : []),
    ...(m.outsidePrograms
      ? [
          [
            `${m.outsidePrograms} enrolled ${m.outsidePrograms === 1 ? "student is" : "students are"} in a class outside every program, so not counted.`,
            "",
          ] as [string, string],
        ]
      : []),
    ...(m.noQualification
      ? [
          [
            `${m.noQualification} faculty ${m.noQualification === 1 ? "member has" : "members have"} no qualification in their staff details.`,
            pages.manage("/members"),
          ] as [string, string],
        ]
      : []),
  ]
  if (items.length === 0) return null
  return (
    <Card>
      <div className="grid gap-2" data-testid="nirf-missing">
        <h2 className="text-title-sm text-ink">What&apos;s missing</h2>
        <ul className="grid list-disc gap-1 pl-5 text-body-sm text-body">
          {items.map(([text, href]) => (
            <li key={text}>
              {text}{" "}
              {href && (
                <Link
                  className="text-primary underline-offset-2 hover:underline"
                  href={href}
                >
                  Fix it
                </Link>
              )}
            </li>
          ))}
        </ul>
      </div>
    </Card>
  )
}

/** The whole year (NIRF tables and NAAC metrics) as one PDF, made in the background. */
function Pack({ slug, yearId }: { slug: string; yearId: string }) {
  const [job, setJob] = useState<string | null>(null)
  const start = useMutation({
    mutationFn: () =>
      api<{ job: string }>(`/orgs/${slug}/accreditation/pack`, {
        body: { yearId },
      }),
    onSuccess: (r) => setJob(r.job),
  })
  return job ? (
    <div className="max-w-md">
      <JobProgress
        id={job}
        label="NIRF and NAAC pack"
        onClose={() => setJob(null)}
      />
    </div>
  ) : (
    <div>
      <Button
        variant="outline"
        disabled={start.isPending}
        onClick={() => start.mutate()}
      >
        Download the pack (PDF)
      </Button>
    </div>
  )
}
