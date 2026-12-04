"use client"

import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query"
import Link from "next/link"
import { useState } from "react"

import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@workspace/ui/components/dialog"

import { ConfirmButton } from "@/components/confirm"
import { Figure, Figures } from "@/components/figures"
import { JobProgress } from "@/components/job-progress"
import { Field, FormMessage, SelectInput, TextInput } from "@/components/form"
import {
  Card,
  Loading,
  PageTitle,
  Pager,
  Table,
} from "@/features/admin/components/shell"
import type { getRun, listRuns } from "@/features/payroll/runs"
import { api } from "@/lib/api/client"
import type { ApiResult } from "@/lib/api/types"
import { formatDateTime } from "@/lib/format"
import { orgPages } from "@/lib/paths"
import { useDebounced } from "@/lib/use-debounced"

type Runs = ApiResult<typeof listRuns>
type Run = ApiResult<typeof getRun>
type Line = Run["items"][number]

const rs = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`
const monthName = (m: string) =>
  new Date(`${m}-01T00:00:00Z`).toLocaleDateString("en-IN", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  })
export const RUN_STATUS: Record<string, string> = {
  preparing: "Being prepared",
  prepared: "Waiting for approval",
  approved: "Approved",
}

/** The months' runs, and preparing one. */
export function RunsTab({ slug }: { slug: string }) {
  const client = useQueryClient()
  const key = ["org", slug, "payroll", "runs"]
  const { data, error } = useQuery({
    queryKey: key,
    queryFn: () => api<Runs>(`/orgs/${slug}/payroll/runs`),
  })
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7))
  const [job, setJob] = useState<string | null>(null)
  const prepare = useMutation({
    mutationFn: () =>
      api<{ job: string }>(`/orgs/${slug}/payroll/runs`, { body: { month } }),
    onSuccess: (r) => setJob(r.job),
    meta: { quiet: true },
  })
  if (!data) return <Loading error={error} />
  return (
    <div className="grid min-w-0 gap-3 *:min-w-0">
      {data.can.prepare && (
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Month">
            <TextInput
              type="month"
              value={month}
              onChange={(e) => setMonth(e.target.value)}
            />
          </Field>
          <Button
            disabled={prepare.isPending || Boolean(job) || !month}
            onClick={() => prepare.mutate()}
          >
            Prepare this month
          </Button>
        </div>
      )}
      {prepare.error && (
        <FormMessage message={{ text: prepare.error.message, kind: "err" }} />
      )}
      {job && (
        <div className="max-w-md">
          <JobProgress
            id={job}
            label="Preparing payroll"
            autoDownload={false}
            onFinished={() => client.invalidateQueries({ queryKey: key })}
            onClose={() => setJob(null)}
          />
        </div>
      )}
      {data.runs.length === 0 ? (
        <p className="text-body-sm text-body">No months yet.</p>
      ) : (
        <Table headers={["Month", "Status", "Staff", "Gross", "Net pay"]}>
          {data.runs.map((r) => (
            <tr key={r.id} data-testid="payroll-run">
              <td>
                <Link
                  className="font-medium text-ink underline-offset-2 hover:underline"
                  href={orgPages(slug).manage(`/payroll/runs/${r.id}`)}
                >
                  {monthName(r.month)}
                </Link>
              </td>
              <td>
                <Badge
                  variant={r.status === "approved" ? "secondary" : "outline"}
                >
                  {RUN_STATUS[r.status]}
                </Badge>
              </td>
              <td className="tabular-nums">{r.totals.staff ?? "—"}</td>
              <td className="tabular-nums">
                {r.totals.gross !== undefined ? rs(r.totals.gross) : "—"}
              </td>
              <td className="tabular-nums">
                {r.totals.net !== undefined ? rs(r.totals.net) : "—"}
              </td>
            </tr>
          ))}
        </Table>
      )}
    </div>
  )
}

/** One month: its totals, its lines, adjusting them, and approving the month. */
const PAYROLL_FILES = [
  ["bank", "Bank transfer (CSV)"],
  ["register", "Salary register (CSV)"],
  ["pf", "PF summary (CSV)"],
  ["ecr", "PF ECR file (for EPFO)"],
  ["esi", "ESI summary (CSV)"],
  ["pt", "Professional tax (CSV)"],
  ["tds", "TDS summary (CSV)"],
] as const

export function RunPage({ slug, id }: { slug: string; id: string }) {
  const client = useQueryClient()
  const [q, setQ] = useState("")
  const [page, setPage] = useState(1)
  const search = useDebounced(q)
  const key = ["org", slug, "payroll", "run", id]
  const { data, error, isPlaceholderData } = useQuery({
    queryKey: [...key, search, page],
    queryFn: () =>
      api<Run>(
        `/orgs/${slug}/payroll/runs/${id}?page=${page}${search ? `&q=${encodeURIComponent(search)}` : ""}`
      ),
    placeholderData: keepPreviousData,
  })
  const [adjusting, setAdjusting] = useState<Line | null>(null)
  const approve = useMutation({
    mutationFn: () =>
      api(`/orgs/${slug}/payroll/runs/${id}/approve`, { method: "POST" }),
    onSuccess: () =>
      client.invalidateQueries({ queryKey: ["org", slug, "payroll"] }),
    meta: { success: "Approved. The month is locked." },
  })
  if (!data) return <Loading error={error} />
  const r = data.run
  const t = r.totals
  return (
    <div className="grid min-w-0 gap-4 *:min-w-0" data-testid="payroll-month">
      <PageTitle>Payroll: {monthName(r.month)}</PageTitle>
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={r.status === "approved" ? "secondary" : "outline"}>
          {RUN_STATUS[r.status]}
        </Badge>
        {r.preparedByName && (
          <span className="text-caption">
            Prepared by {r.preparedByName}
            {r.preparedAt ? `, ${formatDateTime(r.preparedAt)}` : ""}
          </span>
        )}
        {r.approvedByName && (
          <span className="text-caption">
            · Approved by {r.approvedByName}
            {r.approvedAt ? `, ${formatDateTime(r.approvedAt)}` : ""}
          </span>
        )}
        {data.can.approveThis && (
          <ConfirmButton
            size="sm"
            title={`Approve payroll for ${monthName(r.month)}?`}
            description="The month locks: nothing in it can change, payslips go out and the bank file is ready."
            confirmLabel="Approve and lock"
            onConfirm={() => approve.mutate()}
          >
            Approve
          </ConfirmButton>
        )}
        {data.can.approve &&
          r.status === "prepared" &&
          !data.can.approveThis && (
            <span className="text-caption">
              You prepared or adjusted this month, so someone else approves it.
            </span>
          )}
      </div>
      {approve.error && (
        <FormMessage message={{ text: approve.error.message, kind: "err" }} />
      )}
      <Figures>
        <Figure label="Staff" value={String(t.staff ?? 0)} />
        <Figure label="Gross" value={rs(t.gross ?? 0)} />
        <Figure label="Deductions" value={rs(t.deductions ?? 0)} />
        <Figure label="Net pay" value={rs(t.net ?? 0)} />
      </Figures>
      <Figures>
        <Figure
          label="PF (staff + employer)"
          value={rs((t.pfEmployee ?? 0) + (t.pfEmployer ?? 0))}
        />
        <Figure
          label="ESI (staff + employer)"
          value={rs((t.esiEmployee ?? 0) + (t.esiEmployer ?? 0))}
        />
        <Figure label="Professional tax" value={rs(t.pt ?? 0)} />
        <Figure label="TDS" value={rs(t.tds ?? 0)} />
      </Figures>
      {r.status === "approved" && (
        <Card>
          <div className="grid gap-2" data-testid="payroll-files">
            <h2 className="text-title-sm text-ink">Files</h2>
            <p className="text-caption">
              The bank file holds full account numbers; every download is
              logged.
            </p>
            <div className="flex flex-wrap gap-x-4 gap-y-2 text-body-sm">
              {PAYROLL_FILES.map(([file, label]) => (
                <a
                  key={file}
                  href={`/api/v1/orgs/${slug}/payroll/runs/${id}/files/${file}`}
                  className="text-primary underline-offset-2 hover:underline"
                >
                  {label}
                </a>
              ))}
            </div>
          </div>
        </Card>
      )}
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
        <Table
          headers={[
            "Staff",
            "Days paid",
            "Gross",
            "Deductions",
            "TDS",
            "Net pay",
            "",
          ]}
        >
          {data.items.map((l) => (
            <tr key={l.userId} data-testid="payroll-line">
              <td>
                <span className="text-ink">{l.name}</span>
                {l.adjustments.length > 0 && (
                  <span className="block text-caption">
                    {l.adjustments
                      .map(
                        (a) =>
                          `${a.name} ${a.type === "earning" ? "+" : "−"}${rs(a.amount)}`
                      )
                      .join(", ")}
                  </span>
                )}
              </td>
              <td className="tabular-nums">
                {l.payableDays}
                {l.unpaidDays > 0 && (
                  <span className="block text-caption">
                    {l.unpaidDays} unpaid
                  </span>
                )}
              </td>
              <td className="tabular-nums">{rs(l.gross)}</td>
              <td className="tabular-nums">{rs(l.deductions)}</td>
              <td className="tabular-nums">{rs(l.tds)}</td>
              <td className="font-medium tabular-nums">{rs(l.net)}</td>
              <td className="text-right whitespace-nowrap">
                <a
                  href={`/api/v1/orgs/${slug}/payroll/runs/${id}/payslips/${l.userId}`}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={`Payslip for ${l.name}`}
                  className="mr-2 text-body-sm text-primary underline-offset-2 hover:underline"
                >
                  Payslip
                </a>
                {data.can.prepare && r.status === "prepared" && (
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`Adjust ${l.name}`}
                    onClick={() => setAdjusting(l)}
                  >
                    Adjust
                  </Button>
                )}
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
      {adjusting && (
        <AdjustDialog
          slug={slug}
          runId={id}
          line={adjusting}
          onDone={() => setAdjusting(null)}
        />
      )}
    </div>
  )
}

function AdjustDialog({
  slug,
  runId,
  line,
  onDone,
}: {
  slug: string
  runId: string
  line: Line
  onDone: () => void
}) {
  const client = useQueryClient()
  const [rows, setRows] = useState(
    line.adjustments.map((a) => ({ ...a, amountText: String(a.amount) }))
  )
  const save = useMutation({
    mutationFn: () =>
      api(`/orgs/${slug}/payroll/runs/${runId}/lines/${line.userId}`, {
        method: "PUT",
        body: {
          adjustments: rows.map(({ amountText, ...a }) => ({
            ...a,
            amount: Number(amountText || 0),
          })),
        },
      }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["org", slug, "payroll"] })
      onDone()
    },
    meta: { success: "Line adjusted.", quiet: true },
  })
  const setRow = (i: number, patch: Partial<(typeof rows)[number]>) =>
    setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)))
  return (
    <Dialog open onOpenChange={(open) => !open && onDone()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Adjust {line.name}</DialogTitle>
        </DialogHeader>
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            save.mutate()
          }}
        >
          <p className="text-body-sm text-body">
            One-off amounts for this month: an arrear, a bonus, a recovery. They
            count for tax once and are kept if the month is prepared again.
          </p>
          {rows.map((r, i) => (
            <div
              key={i}
              className="grid gap-2 rounded-md border border-border p-3 sm:grid-cols-2"
            >
              <Field label="Name">
                <TextInput
                  value={r.name}
                  onChange={(e) => setRow(i, { name: e.target.value })}
                />
              </Field>
              <Field label="Is">
                <SelectInput
                  value={r.type}
                  onChange={(e) =>
                    setRow(i, {
                      type: e.target.value as "earning" | "deduction",
                    })
                  }
                >
                  <option value="earning">Paid (earning)</option>
                  <option value="deduction">Deducted</option>
                </SelectInput>
              </Field>
              <Field label="Amount (₹)">
                <TextInput
                  type="number"
                  min={1}
                  value={r.amountText}
                  onChange={(e) => setRow(i, { amountText: e.target.value })}
                />
              </Field>
              <Field label="Why">
                <TextInput
                  value={r.reason}
                  onChange={(e) => setRow(i, { reason: e.target.value })}
                />
              </Field>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="justify-self-start"
                onClick={() => setRows(rows.filter((_, j) => j !== i))}
              >
                Remove
              </Button>
            </div>
          ))}
          <Button
            type="button"
            variant="outline"
            className="justify-self-start"
            onClick={() =>
              setRows([
                ...rows,
                {
                  name: "",
                  type: "earning",
                  amount: 0,
                  amountText: "",
                  reason: "",
                },
              ])
            }
          >
            Add an adjustment
          </Button>
          {save.error && (
            <FormMessage message={{ text: save.error.message, kind: "err" }} />
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onDone}>
              Cancel
            </Button>
            <Button type="submit" disabled={save.isPending}>
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
