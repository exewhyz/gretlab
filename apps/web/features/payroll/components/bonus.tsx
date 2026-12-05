"use client"

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"

import { Button } from "@workspace/ui/components/button"

import { Field, FormMessage, SelectInput } from "@/components/form"
import { Card, Table } from "@/features/admin/components/shell"
import type { statutoryBonus } from "@/features/payroll/bonus"
import type { listRuns } from "@/features/payroll/runs"
import type { payrollSettings } from "@/features/payroll/setup"
import { api } from "@/lib/api/client"
import type { ApiResult } from "@/lib/api/types"

type Bonus = ApiResult<typeof statutoryBonus>
type Runs = ApiResult<typeof listRuns>
type Settings = ApiResult<typeof payrollSettings>

const rs = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`

/** Year end's statutory bonus, where the organization has it switched on. */
export function BonusCard({ slug, fy }: { slug: string; fy: string }) {
  const client = useQueryClient()
  const [runId, setRunId] = useState("")
  const settings = useQuery({
    queryKey: ["org", slug, "payroll", "settings"],
    queryFn: () => api<Settings>(`/orgs/${slug}/payroll/settings`),
  })
  const runs = useQuery({
    queryKey: ["org", slug, "payroll", "runs"],
    queryFn: () => api<Runs>(`/orgs/${slug}/payroll/runs`),
    enabled: Boolean(settings.data?.settings.bonusEnabled),
  })
  const ask = (add: boolean) =>
    api<Bonus>(`/orgs/${slug}/payroll/bonus`, {
      body: { fy, ...(add ? { runId } : {}) },
    })
  const work = useMutation({
    mutationFn: () => ask(false),
    meta: { quiet: true },
  })
  const add = useMutation({
    mutationFn: () => ask(true),
    onSuccess: () =>
      client.invalidateQueries({ queryKey: ["org", slug, "payroll"] }),
    meta: { success: "Bonus added to the month.", quiet: true },
  })
  if (!settings.data?.settings.bonusEnabled) return null
  const b = add.data ?? work.data
  const prepared = (runs.data?.runs ?? []).filter(
    (r) => r.status === "prepared"
  )
  return (
    <Card>
      <div className="grid gap-3" data-testid="bonus-card">
        <h2 className="text-title-sm text-ink">Statutory bonus, {fy}</h2>
        <p className="text-body-sm text-body">
          At {settings.data.settings.bonusPercent}% of basic and DA (capped),
          for months within the Act&apos;s limit, from the year&apos;s approved
          months.
        </p>
        <Button
          variant="outline"
          className="w-fit"
          disabled={work.isPending}
          onClick={() => work.mutate()}
        >
          Work it out
        </Button>
        {(work.error ?? add.error) && (
          <FormMessage
            message={{ text: (work.error ?? add.error)!.message, kind: "err" }}
          />
        )}
        {b && (
          <>
            <p className="text-body-sm text-ink">
              {rs(b.total)} for {b.people.filter((p) => p.amount > 0).length}{" "}
              people.
              {add.data ? ` Added to ${add.data.added} lines.` : ""}
            </p>
            <div className="max-h-80 overflow-auto">
              <Table
                headers={["Staff", "Months counted", "Bonus wages", "Bonus"]}
              >
                {b.people.map((p) => (
                  <tr key={p.userId} data-testid="bonus-row">
                    <td className="text-ink">{p.name}</td>
                    <td className="tabular-nums">{p.eligibleMonths}</td>
                    <td className="tabular-nums">{rs(p.bonusWages)}</td>
                    <td className="tabular-nums">
                      {p.amount ? rs(p.amount) : "Not due"}
                    </td>
                  </tr>
                ))}
              </Table>
            </div>
            {b.total > 0 && (
              <div className="flex flex-wrap items-end gap-2">
                <Field label="Add to the month">
                  <SelectInput
                    value={runId}
                    onChange={(e) => setRunId(e.target.value)}
                  >
                    <option value="">Choose a prepared month</option>
                    {prepared.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.month}
                      </option>
                    ))}
                  </SelectInput>
                </Field>
                <Button
                  disabled={!runId || add.isPending}
                  onClick={() => add.mutate()}
                >
                  Add the bonus
                </Button>
              </div>
            )}
          </>
        )}
      </div>
    </Card>
  )
}
