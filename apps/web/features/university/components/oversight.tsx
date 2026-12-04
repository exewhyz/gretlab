"use client"

import { keepPreviousData, useQuery } from "@tanstack/react-query"
import Link from "next/link"
import { useState } from "react"

import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@workspace/ui/components/tabs"

import { Figure, Figures } from "@/components/figures"
import { SelectInput, TextInput } from "@/components/form"
import {
  Loading,
  PageTitle,
  Pager,
  PercentBar,
  Table,
} from "@/features/admin/components/shell"
import type {
  universityCollege,
  universityOverview,
} from "@/features/university/oversight"
import type { universityNirf } from "@/features/university/nirf"
import type { universityPlacements } from "@/features/university/placements"
import { api } from "@/lib/api/client"
import type { ApiResult } from "@/lib/api/types"
import { orgPages } from "@/lib/paths"
import { useDebounced } from "@/lib/use-debounced"

type Overview = ApiResult<typeof universityOverview>
type College = ApiResult<typeof universityCollege>
type Placements = ApiResult<typeof universityPlacements>

const lakh = (v: number | null) => (v === null ? "—" : `₹${v} L`)

function PlacementCell({
  placement: p,
}: {
  placement: College["items"][number]["placement"]
}) {
  if (!p) return <span className="text-caption">—</span>
  return (
    <>
      {p.status === "placed" ? (
        <span className="text-ink">
          {p.company}, {lakh(p.package)}
        </span>
      ) : p.status === "internship" ? (
        <span className="text-ink">Internship, {p.company}</span>
      ) : p.status === "opted_out" ? (
        <span className="text-caption">Opted out</span>
      ) : (
        <span className="text-caption">Not placed yet</span>
      )}
      {p.passingYear && (
        <span className="block text-caption">Passing out {p.passingYear}</span>
      )}
    </>
  )
}

function PlacementsTab({ slug }: { slug: string }) {
  const [q, setQ] = useState("")
  const [year, setYear] = useState("")
  const [page, setPage] = useState(1)
  const query = useDebounced(q)
  const params = new URLSearchParams({ page: String(page), q: query })
  if (year) params.set("year", year)
  const { data, error, isPlaceholderData } = useQuery({
    queryKey: ["org", slug, "oversight", "placements", params.toString()],
    queryFn: () =>
      api<Placements>(`/orgs/${slug}/oversight/placements?${params}`),
    placeholderData: keepPreviousData,
  })
  if (!data) return <Loading error={error} />
  return (
    <div className="grid min-w-0 gap-4 *:min-w-0">
      <p className="max-w-[70ch] text-body-sm text-body">
        Each college&apos;s placements for a passing-out year, counting only its
        students registered with you. Placed means a full-time offer with a
        package; packages are in lakh a year.
      </p>
      <div className="flex flex-wrap items-end gap-2">
        <SelectInput
          className="w-full sm:w-44"
          aria-label="Passing-out year"
          value={String(data.year ?? "")}
          onChange={(e) => {
            setYear(e.target.value)
            setPage(1)
          }}
        >
          {data.years.length === 0 && <option value="">No year yet</option>}
          {data.years.map((y) => (
            <option key={y} value={y}>
              Passing out {y}
            </option>
          ))}
        </SelectInput>
        <Search
          label="Search colleges"
          placeholder="Name or college code"
          value={q}
          onChange={(v) => {
            setQ(v)
            setPage(1)
          }}
        />
        {data.year !== null && (
          <a
            className="text-body-sm text-primary underline-offset-2 hover:underline sm:ml-auto"
            href={`/api/v1/orgs/${slug}/oversight/placements?format=csv&year=${data.year}`}
          >
            Download (CSV)
          </a>
        )}
      </div>
      {data.year === null ? (
        <p className="text-body-sm text-body">
          No registered student has a passing-out year in a college&apos;s
          placement cell yet.
        </p>
      ) : data.items.length === 0 ? (
        <p className="text-body-sm text-body">No college matches.</p>
      ) : (
        <div className={isPlaceholderData ? "opacity-60" : undefined}>
          <Table
            headers={[
              "College",
              "Eligible",
              "Placed",
              "Offers",
              "Highest",
              "Median",
            ]}
          >
            {data.items.map((c) => (
              <tr key={c.id} data-testid="oversight-placements">
                <td>
                  <Link
                    className="font-medium text-ink underline-offset-2 hover:underline"
                    href={orgPages(slug).manage(`/oversight/${c.id}`)}
                  >
                    {c.name}
                  </Link>
                  {c.code && (
                    <span className="ml-2 font-mono text-caption">
                      {c.code}
                    </span>
                  )}
                </td>
                <td className="tabular-nums">
                  {c.eligible}
                  {c.students > c.eligible && (
                    <span className="block text-caption">
                      {c.students - c.eligible} opted out
                    </span>
                  )}
                </td>
                <td>
                  <PercentBar value={c.placedPercent} low={50} />
                  <span className="block text-caption">
                    {c.placed} placed
                    {c.internships ? ` · ${c.internships} internship only` : ""}
                  </span>
                </td>
                <td className="tabular-nums">{c.offers}</td>
                <td className="tabular-nums">{lakh(c.highest)}</td>
                <td className="tabular-nums">{lakh(c.median)}</td>
              </tr>
            ))}
          </Table>
          <Pager
            page={data.page}
            pages={data.pages}
            total={data.total}
            perPage={data.perPage}
            onPage={setPage}
          />
        </div>
      )}
    </div>
  )
}

function Search({
  value,
  onChange,
  label,
  placeholder,
}: {
  value: string
  onChange: (v: string) => void
  label: string
  placeholder: string
}) {
  return (
    <div className="w-full sm:w-72">
      <TextInput
        aria-label={label}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  )
}

/** A university's Manage › Oversight: each affiliated college at a glance. */
export function UniversityOversight({ slug }: { slug: string }) {
  return (
    <div className="grid min-w-0 gap-4 *:min-w-0">
      <PageTitle>Oversight</PageTitle>
      <Tabs defaultValue="colleges" className="min-w-0">
        <TabsList>
          <TabsTrigger value="colleges">Colleges</TabsTrigger>
          <TabsTrigger value="placements">Placements</TabsTrigger>
          <TabsTrigger value="nirf">NIRF</TabsTrigger>
        </TabsList>
        <TabsContent value="colleges" className="min-w-0 pt-4">
          <CollegesTab slug={slug} />
        </TabsContent>
        <TabsContent value="placements" className="min-w-0 pt-4">
          <PlacementsTab slug={slug} />
        </TabsContent>
        <TabsContent value="nirf" className="min-w-0 pt-4">
          <NirfTab slug={slug} />
        </TabsContent>
      </Tabs>
    </div>
  )
}

function CollegesTab({ slug }: { slug: string }) {
  const [q, setQ] = useState("")
  const [page, setPage] = useState(1)
  const query = useDebounced(q)
  const { data, error, isPlaceholderData } = useQuery({
    queryKey: ["org", slug, "oversight", query, page],
    queryFn: () =>
      api<Overview>(
        `/orgs/${slug}/oversight?page=${page}&q=${encodeURIComponent(query)}`
      ),
    placeholderData: keepPreviousData,
  })
  if (!data) return <Loading error={error} />
  return (
    <div className="grid min-w-0 gap-4 *:min-w-0">
      <p className="max-w-[70ch] text-body-sm text-body">
        Your affiliated colleges&apos; academics: registered students,
        attendance over the last {data.days.attendance} days, the latest
        published results and coding lab use over {data.days.coding} days. Never
        their fees, parents, hostel, transport, leave or staff.
      </p>
      <Figures>
        <Figure label="Colleges" value={data.totals.colleges} />
        <Figure label="Registered students" value={data.totals.registered} />
        <Figure label="Registrations waiting" value={data.totals.waiting} />
      </Figures>
      <Search
        label="Search colleges"
        placeholder="Name or college code"
        value={q}
        onChange={(v) => {
          setQ(v)
          setPage(1)
        }}
      />
      {data.items.length === 0 ? (
        <p className="text-body-sm text-body">
          {query ? "No college matches." : "No affiliated colleges yet."}
        </p>
      ) : (
        <div className={isPlaceholderData ? "opacity-60" : undefined}>
          <Table
            headers={[
              "College",
              "Students",
              "Attendance",
              "Latest results",
              "Coding lab",
            ]}
          >
            {data.items.map((c) => (
              <tr key={c.id} data-testid="oversight-college">
                <td>
                  <Link
                    className="font-medium text-ink underline-offset-2 hover:underline"
                    href={orgPages(slug).manage(`/oversight/${c.id}`)}
                  >
                    {c.name}
                  </Link>
                  {c.code && (
                    <span className="ml-2 font-mono text-caption">
                      {c.code}
                    </span>
                  )}
                </td>
                <td className="tabular-nums">
                  {c.registered}
                  {c.waiting > 0 && (
                    <span className="block text-caption">
                      {c.waiting} waiting
                    </span>
                  )}
                </td>
                <td>
                  <PercentBar value={c.attendance} low={75} />
                </td>
                <td>
                  {c.results ? (
                    <>
                      <PercentBar value={c.results.percent} low={50} />
                      <span className="block text-caption">
                        {c.results.passed} of {c.results.sat} passed ·{" "}
                        {c.results.exam}, sem {c.results.semester}
                      </span>
                    </>
                  ) : (
                    <span className="text-caption">None published yet</span>
                  )}
                </td>
                <td className="tabular-nums">
                  {c.submissions}
                  <span className="block text-caption">
                    {c.submissions === 1
                      ? "graded submission"
                      : "graded submissions"}
                  </span>
                </td>
              </tr>
            ))}
          </Table>
          <Pager
            page={data.page}
            pages={data.pages}
            total={data.total}
            perPage={data.perPage}
            onPage={setPage}
          />
        </div>
      )}
    </div>
  )
}

/** One affiliated college: its registered students with attendance, coding and results. */
export function UniversityCollegeView({
  slug,
  collegeId,
}: {
  slug: string
  collegeId: string
}) {
  const [q, setQ] = useState("")
  const [page, setPage] = useState(1)
  const query = useDebounced(q)
  const { data, error, isPlaceholderData } = useQuery({
    queryKey: ["org", slug, "oversight", collegeId, query, page],
    queryFn: () =>
      api<College>(
        `/orgs/${slug}/oversight/${collegeId}?page=${page}&q=${encodeURIComponent(query)}`
      ),
    placeholderData: keepPreviousData,
  })
  if (!data) return <Loading error={error} />
  return (
    <div className="grid min-w-0 gap-4 *:min-w-0">
      <PageTitle>{data.college.name}</PageTitle>
      <p className="text-body-sm text-body">
        <Link
          className="text-ink underline underline-offset-2"
          href={orgPages(slug).manage("/oversight")}
        >
          Oversight
        </Link>
        {data.college.code && (
          <>
            {" · "}College code{" "}
            <span className="font-mono text-ink">{data.college.code}</span>
          </>
        )}
        {data.latestExam &&
          ` · Results from ${data.latestExam.name}, semester ${data.latestExam.semester}`}
      </p>
      <Figures>
        <Figure label="Registered students" value={data.total} />
      </Figures>
      <Search
        label="Search students"
        placeholder="Name or registration number"
        value={q}
        onChange={(v) => {
          setQ(v)
          setPage(1)
        }}
      />
      {data.items.length === 0 ? (
        <p className="text-body-sm text-body">
          {query ? "No student matches." : "No registered students yet."}
        </p>
      ) : (
        <div className={isPlaceholderData ? "opacity-60" : undefined}>
          <Table
            headers={[
              "Registration",
              "Student",
              "Program",
              "Attendance",
              "SGPA",
              "Coding lab",
              "Placement",
            ]}
          >
            {data.items.map((s) => (
              <tr key={s.studentId} data-testid="oversight-student">
                <td className="font-mono text-ink">{s.regNo ?? "—"}</td>
                <td className="text-ink">{s.name}</td>
                <td>
                  {s.program}
                  <span className="block text-caption">
                    Admitted {s.admissionYear}
                  </span>
                </td>
                <td>
                  <PercentBar value={s.attendance} low={75} />
                </td>
                <td className="tabular-nums">
                  {s.result ? (
                    <>
                      {s.result.sgpa == null ? "—" : s.result.sgpa.toFixed(2)}
                      {s.result.backlogs > 0 && (
                        <span className="block text-caption text-destructive">
                          {s.result.backlogs} backlog
                          {s.result.backlogs === 1 ? "" : "s"}
                        </span>
                      )}
                    </>
                  ) : (
                    "—"
                  )}
                </td>
                <td className="tabular-nums">{s.submissions}</td>
                <td>
                  <PlacementCell placement={s.placement} />
                </td>
              </tr>
            ))}
          </Table>
          <Pager
            page={data.page}
            pages={data.pages}
            total={data.total}
            perPage={data.perPage}
            onPage={setPage}
          />
        </div>
      )}
    </div>
  )
}

type Nirf = ApiResult<typeof universityNirf>

const pct = (v: number | null | undefined) =>
  v === null || v === undefined ? "—" : `${v}%`

function NirfTab({ slug }: { slug: string }) {
  const [q, setQ] = useState("")
  const [page, setPage] = useState(1)
  const query = useDebounced(q)
  const { data, error, isPlaceholderData } = useQuery({
    queryKey: ["org", slug, "oversight", "nirf", query, page],
    queryFn: () =>
      api<Nirf>(
        `/orgs/${slug}/oversight/nirf?page=${page}&q=${encodeURIComponent(query)}`
      ),
    placeholderData: keepPreviousData,
  })
  if (!data) return <Loading error={error} />
  return (
    <div className="grid min-w-0 gap-4 *:min-w-0">
      <p className="max-w-[70ch] text-body-sm text-body">
        Each college&apos;s NIRF figures for its own current academic year, from
        its records: totals only. Graduating in time and pass percentage need
        the college to mark its programs (under NIRF and NAAC).
      </p>
      <div className="flex flex-wrap items-end gap-2">
        <Search
          label="Search colleges"
          placeholder="Name or college code"
          value={q}
          onChange={(v) => {
            setQ(v)
            setPage(1)
          }}
        />
        <a
          className="text-body-sm text-primary underline-offset-2 hover:underline sm:ml-auto"
          href={`/api/v1/orgs/${slug}/oversight/nirf?format=csv`}
        >
          Download (CSV)
        </a>
      </div>
      {data.items.length === 0 ? (
        <p className="text-body-sm text-body">
          {query ? "No college matches." : "No affiliated colleges yet."}
        </p>
      ) : (
        <div className={isPlaceholderData ? "opacity-60" : undefined}>
          <Table
            headers={[
              "College",
              "Students",
              "Faculty",
              "Per faculty",
              "PhD",
              "In time",
              "Passed",
            ]}
          >
            {data.items.map(({ id, name, code, figures: f }) => (
              <tr key={id} data-testid="oversight-nirf">
                <td>
                  <span className="font-medium text-ink">{name}</span>
                  {code && (
                    <span className="ml-2 font-mono text-caption">{code}</span>
                  )}
                  <span className="block text-caption">
                    {f
                      ? `${f.year}${f.programs ? "" : " · programs not marked"}`
                      : "No academic year"}
                  </span>
                </td>
                <td className="tabular-nums">{f?.students ?? "—"}</td>
                <td className="tabular-nums">{f?.faculty ?? "—"}</td>
                <td className="tabular-nums">{f?.perFaculty ?? "—"}</td>
                <td className="tabular-nums">{pct(f?.phdPercent)}</td>
                <td className="tabular-nums">
                  {pct(f?.inTimePercent)}
                  {f?.graduating ? (
                    <span className="block text-caption">
                      of {f.graduating}
                    </span>
                  ) : null}
                </td>
                <td className="tabular-nums">
                  {pct(f?.passPercent)}
                  {f?.appeared ? (
                    <span className="block text-caption">of {f.appeared}</span>
                  ) : null}
                </td>
              </tr>
            ))}
          </Table>
          <Pager
            page={data.page}
            pages={data.pages}
            total={data.total}
            perPage={data.perPage}
            onPage={setPage}
          />
        </div>
      )}
    </div>
  )
}
