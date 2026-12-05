"use client"

import { keepPreviousData, useQuery } from "@tanstack/react-query"
import { useState } from "react"

import { SelectInput, TextInput } from "@/components/form"
import { Card, Loading, Pager, Table } from "@/features/admin/components/shell"
import type { yearEnd } from "@/features/payroll/year-end"
import { api } from "@/lib/api/client"
import type { ApiResult } from "@/lib/api/types"
import { useDebounced } from "@/lib/use-debounced"

import { BonusCard } from "./bonus"
import { GratuityLiability } from "./gratuity"

type YearEnd = ApiResult<typeof yearEnd>

const rs = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`

/** Payroll › Year end: a financial year's 24Q data by quarter, and each person's Form 16 Part B. */
export function YearEndTab({ slug }: { slug: string }) {
  const [fy, setFy] = useState("")
  const [q, setQ] = useState("")
  const [page, setPage] = useState(1)
  const search = useDebounced(q)
  const params = new URLSearchParams({ page: String(page) })
  if (fy) params.set("fy", fy)
  if (search) params.set("q", search)
  const { data, error, isPlaceholderData } = useQuery({
    queryKey: ["org", slug, "payroll", "year-end", params.toString()],
    queryFn: () => api<YearEnd>(`/orgs/${slug}/payroll/year-end?${params}`),
    placeholderData: keepPreviousData,
  })
  if (!data) return <Loading error={error} />
  if (!data.fy)
    return (
      <p className="text-body-sm text-body">
        Once a month is approved, its year&apos;s Form 16 and 24Q data are here.
      </p>
    )
  const base = `/api/v1/orgs/${slug}/payroll`
  const link =
    "text-primary underline-offset-2 hover:underline whitespace-nowrap"
  return (
    <div
      className="grid min-w-0 gap-4 *:min-w-0"
      data-testid="payroll-year-end"
    >
      <SelectInput
        className="w-full sm:w-48"
        aria-label="Financial year"
        value={data.fy}
        onChange={(e) => {
          setFy(e.target.value)
          setPage(1)
        }}
      >
        {data.years.map((y) => (
          <option key={y} value={y}>
            {y}
          </option>
        ))}
      </SelectInput>
      <Card>
        <div className="grid gap-2">
          <h2 className="text-title-sm text-ink">24Q data</h2>
          <p className="text-caption">
            Laid out as the quarterly return asks, to load into NSDL&apos;s
            return software with the challans you deposited. Every download is
            logged.
          </p>
          <div className="grid gap-1 text-body-sm sm:grid-cols-2">
            {[1, 2, 3, 4].map((quarter) => (
              <div key={quarter} className="flex flex-wrap gap-x-3">
                <span className="text-ink">Q{quarter}</span>
                <a
                  className={link}
                  href={`${base}/tds-return?fy=${data.fy}&quarter=${quarter}&part=deductees`}
                >
                  Deductees (Annexure I)
                </a>
                {quarter === 4 && (
                  <a
                    className={link}
                    href={`${base}/tds-return?fy=${data.fy}&quarter=4&part=salary`}
                  >
                    Salary details (Annexure II)
                  </a>
                )}
              </div>
            ))}
          </div>
        </div>
      </Card>
      <GratuityLiability slug={slug} />
      <BonusCard slug={slug} fy={data.fy} />
      <TextInput
        className="w-full sm:w-72"
        aria-label="Search staff"
        placeholder="Search by name or email"
        value={q}
        onChange={(e) => {
          setQ(e.target.value)
          setPage(1)
        }}
      />
      <div className={isPlaceholderData ? "opacity-60" : undefined}>
        <Table headers={["Staff", "Months", "Gross", "TDS", ""]}>
          {data.items.map((p) => (
            <tr key={p.userId} data-testid="year-end-row">
              <td className="text-ink">{p.name}</td>
              <td className="tabular-nums">{p.months}</td>
              <td className="tabular-nums">{rs(p.gross)}</td>
              <td className="tabular-nums">{rs(p.tds)}</td>
              <td className="text-right">
                <a
                  className={link}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={`Form 16 Part B for ${p.name}`}
                  href={`${base}/form16/${data.fy}/${p.userId}`}
                >
                  Form 16 Part B
                </a>
              </td>
            </tr>
          ))}
        </Table>
      </div>
      <Pager
        page={data.page}
        pages={data.pages}
        total={data.total}
        perPage={data.perPage}
        onPage={setPage}
      />
    </div>
  )
}
