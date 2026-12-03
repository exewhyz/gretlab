"use client"

import { keepPreviousData, useQuery } from "@tanstack/react-query"
import { lakh } from "@workspace/judge"
import { useState } from "react"

import { Figure, Figures } from "@/components/figures"
import { SelectInput } from "@/components/form"
import { Loading, Table } from "@/features/admin/components/shell"
import type { placementRecord } from "@/features/placements/record"
import { api } from "@/lib/api/client"
import type { ApiResult } from "@/lib/api/types"

type Data = ApiResult<typeof placementRecord>

const pkg = (v: number | null) => (v === null ? "—" : lakh(v))

/** Manage › Placements › Record: a passing-out year by branch and company. */
export function RecordTab({ slug }: { slug: string }) {
  const [year, setYear] = useState<number | null>(null)
  const { data, error } = useQuery({
    queryKey: ["org", slug, "placements", "record", year],
    queryFn: () =>
      api<Data>(
        `/orgs/${slug}/placements/record${year ? `?year=${year}` : ""}`
      ),
    placeholderData: keepPreviousData,
  })
  if (!data) return <Loading error={error} />
  if (data.year === null || !data.total)
    return (
      <p className="text-body-sm text-body">
        No passing-out years yet. Set them for each class under Students.
      </p>
    )
  const t = data.total
  return (
    <div
      className="grid min-w-0 gap-4 *:min-w-0"
      data-testid="placement-record"
    >
      <div className="flex flex-wrap items-end gap-2">
        <SelectInput
          aria-label="Passing-out year"
          className="w-full sm:w-48"
          value={String(data.year)}
          onChange={(e) => setYear(Number(e.target.value))}
        >
          {data.years.map((y) => (
            <option key={y} value={y}>
              Class of {y}
            </option>
          ))}
        </SelectInput>
        <a
          href={`/api/v1/orgs/${slug}/placements/record?year=${data.year}&format=csv`}
          download
          className="inline-flex h-9 items-center rounded-md border border-border px-4 text-body-sm font-medium text-ink"
        >
          Download CSV
        </a>
      </div>
      <Figures>
        <Figure
          label="Placed"
          value={t.placedPercent === null ? "—" : `${t.placedPercent}%`}
          hint={`${t.placed} of ${t.eligible} eligible`}
        />
        <Figure
          label="Offers"
          value={String(t.offers)}
          hint={t.internships ? `and ${t.internships} internships` : undefined}
        />
        <Figure label="Highest" value={pkg(t.highest)} />
        <Figure
          label="Median"
          value={pkg(t.median)}
          hint={t.average === null ? undefined : `Average ${lakh(t.average)}`}
        />
      </Figures>
      <section className="grid gap-2">
        <h2 className="text-title-sm text-ink">By branch</h2>
        <Table
          headers={[
            "Branch",
            "Eligible",
            "Placed",
            "Offers",
            "Highest",
            "Median",
            "Average",
          ]}
        >
          {data.branches.map((b) => (
            <tr key={b.id || "none"} data-testid="record-branch">
              <td className="text-ink">{b.name}</td>
              <td className="tabular-nums">{b.eligible}</td>
              <td className="tabular-nums">
                {b.placed}
                {b.placedPercent !== null && (
                  <span className="block text-caption">{b.placedPercent}%</span>
                )}
              </td>
              <td className="tabular-nums">{b.offers}</td>
              <td className="tabular-nums">{pkg(b.highest)}</td>
              <td className="tabular-nums">{pkg(b.median)}</td>
              <td className="tabular-nums">{pkg(b.average)}</td>
            </tr>
          ))}
        </Table>
      </section>
      <section className="grid gap-2">
        <h2 className="text-title-sm text-ink">Companies</h2>
        {data.companies.length === 0 ? (
          <p className="text-body-sm text-body">No offers yet this year.</p>
        ) : (
          <Table headers={["Company", "Offers", "Accepted", "Highest"]}>
            {data.companies.map((c) => (
              <tr key={c.name}>
                <td className="text-ink">{c.name}</td>
                <td className="tabular-nums">{c.offers}</td>
                <td className="tabular-nums">{c.accepted}</td>
                <td className="tabular-nums">{pkg(c.highest)}</td>
              </tr>
            ))}
          </Table>
        )}
      </section>
    </div>
  )
}
