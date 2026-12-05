"use client"

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"

import { Button } from "@workspace/ui/components/button"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@workspace/ui/components/dialog"

import { Field, FormMessage, SelectInput, TextInput } from "@/components/form"
import { Card, Loading, Table } from "@/features/admin/components/shell"
import type {
  gratuityLiability,
  staffGratuity,
} from "@/features/payroll/gratuity"
import type { listRuns } from "@/features/payroll/runs"
import { api } from "@/lib/api/client"
import type { ApiResult } from "@/lib/api/types"
import { formatDate } from "@/lib/format"

type Quote = ApiResult<typeof staffGratuity>
type Liability = ApiResult<typeof gratuityLiability>
type Runs = ApiResult<typeof listRuns>

const rs = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`

const REASONS = [
  ["leaving", "Leaving"],
  ["retirement", "Retirement"],
  ["death", "Death"],
  ["disablement", "Disablement"],
] as const

/** Works out someone's gratuity on leaving, and adds it to a prepared month. */
export function GratuityDialog({
  slug,
  staffId,
  name,
  onDone,
}: {
  slug: string
  staffId: string
  name: string
  onDone: () => void
}) {
  const client = useQueryClient()
  const [leftOn, setLeftOn] = useState(new Date().toISOString().slice(0, 10))
  const [reason, setReason] = useState<(typeof REASONS)[number][0]>("leaving")
  const [runId, setRunId] = useState("")
  const runs = useQuery({
    queryKey: ["org", slug, "payroll", "runs"],
    queryFn: () => api<Runs>(`/orgs/${slug}/payroll/runs`),
  })
  const prepared = (runs.data?.runs ?? []).filter(
    (r) => r.status === "prepared"
  )
  const ask = (add: boolean) =>
    api<Quote>(`/orgs/${slug}/payroll/staff/${staffId}/gratuity`, {
      body: { leftOn, reason, ...(add ? { runId } : {}) },
    })
  const quote = useMutation({
    mutationFn: () => ask(false),
    meta: { quiet: true },
  })
  const add = useMutation({
    mutationFn: () => ask(true),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["org", slug, "payroll"] })
      onDone()
    },
    meta: { success: "Gratuity added to the month.", quiet: true },
  })
  const q = quote.data
  return (
    <Dialog open onOpenChange={(open) => !open && onDone()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Gratuity for {name}</DialogTitle>
        </DialogHeader>
        <div className="grid gap-3" data-testid="gratuity-dialog">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Last day">
              <TextInput
                type="date"
                value={leftOn}
                onChange={(e) => {
                  setLeftOn(e.target.value)
                  quote.reset()
                }}
              />
            </Field>
            <Field label="Why">
              <SelectInput
                value={reason}
                onChange={(e) => {
                  setReason(e.target.value as typeof reason)
                  quote.reset()
                }}
              >
                {REASONS.map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </SelectInput>
            </Field>
          </div>
          <Button
            variant="outline"
            className="w-fit"
            disabled={quote.isPending}
            onClick={() => quote.mutate()}
          >
            Work it out
          </Button>
          {quote.error && (
            <FormMessage message={{ text: quote.error.message, kind: "err" }} />
          )}
          {q && (
            <div
              className="grid gap-1 text-body-sm"
              data-testid="gratuity-quote"
            >
              <p>
                Joined {formatDate(q.joined)} (from the {q.joinedFrom}):{" "}
                {q.completed} completed years, counted as {q.years}.
              </p>
              <p>Basic and DA a month: {rs(q.wage)}.</p>
              {q.eligible ? (
                <p className="text-ink">
                  Gratuity: <strong>{rs(q.amount)}</strong>
                  {q.amount > q.taxFree
                    ? `, of which ${rs(q.taxFree)} is tax-free`
                    : ", all tax-free"}
                  .
                </p>
              ) : (
                <p className="text-ink">
                  Not due: fewer than five completed years.
                </p>
              )}
            </div>
          )}
          {q?.eligible && (
            <Field
              label="Add to the month"
              help={
                prepared.length === 0
                  ? "Prepare their last month first; it's added there as a one-off."
                  : "A prepared month; it's added to their line as a one-off."
              }
            >
              <SelectInput
                value={runId}
                onChange={(e) => setRunId(e.target.value)}
              >
                <option value="">Choose a month</option>
                {prepared.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.month}
                  </option>
                ))}
              </SelectInput>
            </Field>
          )}
          {add.error && (
            <FormMessage message={{ text: add.error.message, kind: "err" }} />
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onDone}>
            Close
          </Button>
          {q?.eligible && (
            <Button
              disabled={!runId || add.isPending}
              onClick={() => add.mutate()}
            >
              Add to the month
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** The gratuity everyone has earned so far: the liability, for the accounts. */
export function GratuityLiability({ slug }: { slug: string }) {
  const { data, error } = useQuery({
    queryKey: ["org", slug, "payroll", "gratuity"],
    queryFn: () => api<Liability>(`/orgs/${slug}/payroll/gratuity`),
  })
  if (!data) return <Loading error={error} />
  return (
    <Card>
      <div className="grid gap-3" data-testid="gratuity-liability">
        <h2 className="text-title-sm text-ink">Gratuity earned so far</h2>
        {!data.rules ? (
          <p className="text-body-sm text-body">
            This year&apos;s payroll rules aren&apos;t checked yet.
          </p>
        ) : (
          <>
            <p className="text-body-sm text-body">
              {rs(data.total)} in all, as if everyone left today;{" "}
              {rs(data.vested)} of it for those past five years, who&apos;d be
              paid it on leaving.
            </p>
            {data.people.length > 0 && (
              <div className="max-h-96 overflow-auto">
                <Table
                  headers={[
                    "Staff",
                    "Joined",
                    "Years",
                    "Basic and DA",
                    "Earned",
                  ]}
                >
                  {data.people.map((p) => (
                    <tr key={p.userId}>
                      <td className="text-ink">{p.name}</td>
                      <td>
                        {formatDate(p.joined)}
                        {p.joinedFrom === "pay start" && (
                          <span className="block text-caption">pay start</span>
                        )}
                      </td>
                      <td className="tabular-nums">{p.years}</td>
                      <td className="tabular-nums">{rs(p.wage)}</td>
                      <td className="tabular-nums">{rs(p.amount)}</td>
                    </tr>
                  ))}
                </Table>
              </div>
            )}
          </>
        )}
      </div>
    </Card>
  )
}
