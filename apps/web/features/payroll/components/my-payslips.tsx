"use client"

import { useQuery } from "@tanstack/react-query"

import { Card, Loading, PageTitle } from "@/features/admin/components/shell"
import type { myPayslips } from "@/features/payroll/outputs"
import { api } from "@/lib/api/client"
import type { ApiResult } from "@/lib/api/types"

type Data = ApiResult<typeof myPayslips>

const rs = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`
const monthName = (m: string) =>
  new Date(`${m}-01T00:00:00Z`).toLocaleDateString("en-IN", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  })

/** My payslips: every approved month a staff member was paid in, with the PDF. */
export function MyPayslips({ slug }: { slug: string }) {
  const { data, error } = useQuery({
    queryKey: ["org", slug, "payroll", "mine"],
    queryFn: () => api<Data>(`/orgs/${slug}/payroll/mine`),
  })
  if (!data) return <Loading error={error} />
  return (
    <div className="grid min-w-0 gap-4 *:min-w-0">
      <PageTitle>My payslips</PageTitle>
      {data.years.length > 0 && (
        <p className="text-body-sm text-body" data-testid="my-form16">
          Form 16 Part B:{" "}
          {data.years.map((fy, i) => (
            <span key={fy}>
              {i > 0 && " · "}
              <a
                href={`/api/v1/orgs/${slug}/payroll/form16/${fy}/me`}
                target="_blank"
                rel="noreferrer"
                className="text-primary underline-offset-2 hover:underline"
              >
                {fy}
              </a>
            </span>
          ))}
          . Your employer gives you Part A from TRACES with it.
        </p>
      )}
      {data.payslips.length === 0 ? (
        <p className="text-body-sm text-body">
          No payslips yet. They appear here once a month&apos;s payroll is
          approved.
        </p>
      ) : (
        data.payslips.map((p) => (
          <Card key={p.runId}>
            <article className="grid gap-3" data-testid="my-payslip">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-title-sm text-ink">{monthName(p.month)}</h2>
                <span className="text-title-sm text-ink tabular-nums">
                  {rs(p.net)}
                </span>
              </div>
              <p className="text-caption">
                {p.payableDays} days paid
                {p.unpaidDays ? `, ${p.unpaidDays} unpaid` : ""} · gross{" "}
                {rs(p.gross)} · deductions {rs(p.deductions)}
              </p>
              <div className="grid gap-4 sm:grid-cols-2">
                <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 text-body-sm">
                  {p.detail.earnings.map((e, i) => (
                    <div key={i} className="contents">
                      <dt className="text-body">{e.name}</dt>
                      <dd className="text-right tabular-nums">
                        {rs(e.amount)}
                      </dd>
                    </div>
                  ))}
                </dl>
                <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 text-body-sm">
                  {p.detail.deductions.map((e, i) => (
                    <div key={i} className="contents">
                      <dt className="text-body">{e.name}</dt>
                      <dd className="text-right tabular-nums">
                        −{rs(e.amount)}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>
              <a
                href={`/api/v1/orgs/${slug}/payroll/runs/${p.runId}/payslips/me`}
                target="_blank"
                rel="noreferrer"
                className="w-fit text-body-sm text-primary underline-offset-2 hover:underline"
              >
                Payslip (PDF)
              </a>
            </article>
          </Card>
        ))
      )}
    </div>
  )
}
