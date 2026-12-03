"use client"

import { keepPreviousData, useQuery } from "@tanstack/react-query"
import { useState } from "react"

import { SelectInput } from "@/components/form"
import { Loading, Table } from "@/features/admin/components/shell"
import type { naacMetrics } from "@/features/accreditation/naac"
import { api } from "@/lib/api/client"
import type { ApiResult } from "@/lib/api/types"

type Data = ApiResult<typeof naacMetrics>
type Ready = Extract<Data, { metrics: unknown }>

/** Manage › NIRF and NAAC › NAAC: the year's quantitative metrics and PO attainment. */
export function NaacTab({ slug }: { slug: string }) {
  const [yearId, setYearId] = useState("")
  const { data, error } = useQuery({
    queryKey: ["org", slug, "accreditation", "naac", yearId],
    queryFn: () =>
      api<Data>(
        `/orgs/${slug}/accreditation/naac${yearId ? `?year=${yearId}` : ""}`
      ),
    placeholderData: keepPreviousData,
  })
  if (!data) return <Loading error={error} />
  if (!data.year || !("metrics" in data))
    return <p className="text-body-sm text-body">Add an academic year first.</p>
  const d = data as Ready
  return (
    <div className="grid min-w-0 gap-6 *:min-w-0" data-testid="naac">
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
        <a
          href={`/api/v1/orgs/${slug}/accreditation/naac?year=${d.year.id}&format=csv`}
          download
          className="inline-flex h-9 items-center rounded-md border border-border px-4 text-body-sm font-medium text-ink"
        >
          Download CSV
        </a>
      </div>
      <p className="max-w-3xl text-caption">
        Numbers in brackets are the metrics&apos; numbers in NAAC&apos;s 2017
        manual, which colleges still go by; NAAC&apos;s newer framework
        hasn&apos;t published its own. Check each against your records before
        filing.
      </p>
      <Table headers={["Metric", "Value", "From"]}>
        {d.metrics.map((m) => (
          <tr key={m.key} data-testid="naac-metric">
            <td data-wrap className="min-w-64">
              <span className="text-ink">
                {m.label}
                {m.ref !== "—" && (
                  <span className="text-caption"> ({m.ref})</span>
                )}
              </span>
              <span className="block max-w-md text-caption">{m.how}</span>
            </td>
            <td className="text-title-sm text-ink tabular-nums">{m.value}</td>
            <td data-wrap className="min-w-48 text-caption">
              {m.detail}
            </td>
          </tr>
        ))}
      </Table>
      {d.programOutcomes.length > 0 && (
        <section className="grid gap-2">
          <h2 className="text-title-sm text-ink">Program outcome attainment</h2>
          <p className="text-caption">
            Each PO&apos;s attainment (0 to 3), averaged over the classes that
            map their course outcomes to it.
          </p>
          <Table headers={["Program outcome", "Average attainment"]}>
            {d.programOutcomes.map((p) => (
              <tr key={p.code}>
                <td className="text-ink">{p.code}</td>
                <td className="tabular-nums">{p.average}</td>
              </tr>
            ))}
          </Table>
        </section>
      )}
    </div>
  )
}
