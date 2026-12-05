"use client"

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  BONUS_DEFAULTS,
  GRATUITY_DEFAULTS,
  INDIAN_STATES,
  type YearRules,
} from "@workspace/judge"
import { useState } from "react"

import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"

import {
  Check,
  Field,
  FormMessage,
  SelectInput,
  TextArea,
  TextInput,
} from "@/components/form"
import { Card, Loading, PageTitle } from "@/features/admin/components/shell"
import type { payrollRules } from "@/features/payroll/rules"
import { api } from "@/lib/api/client"
import type { ApiResult } from "@/lib/api/types"

type Data = ApiResult<typeof payrollRules>
type Slab = { upTo: string; rate: string }
type PtSlab = { from: string; amount: string; february: string; women: string }

const num = (v: string) => Number(v || 0)
const opt = (v: string) => (v.trim() === "" ? undefined : Number(v))

/** Dashboard › Payroll rules: each financial year's rates, and marking a year checked. */
export function PayrollRulesAdmin() {
  const { data, error } = useQuery({
    queryKey: ["admin", "payroll-rules"],
    queryFn: () => api<Data>("/admin/payroll-rules"),
  })
  const [fy, setFy] = useState("")
  if (!data) return <Loading error={error} />
  const year = fy || data.years[0] || ""
  return (
    <div className="grid min-w-0 gap-4 *:min-w-0">
      <PageTitle>Payroll rules</PageTitle>
      <p className="max-w-3xl text-body-sm text-body">
        The rates every organization&apos;s payroll uses, by financial year. A
        year is used only once it&apos;s marked checked: confirm each figure
        against the current EPFO, ESIC, income tax and state notifications
        first.
      </p>
      <div className="flex flex-wrap items-end gap-2">
        <SelectInput
          aria-label="Financial year"
          className="w-full sm:w-40"
          value={year}
          onChange={(e) => setFy(e.target.value)}
        >
          {data.years.map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </SelectInput>
        <AddYear years={data.years} onAdded={setFy} />
      </div>
      {year && data.rules[year] && (
        <YearEditor key={year} fy={year} rules={data.rules[year]} />
      )}
    </div>
  )
}

function AddYear({
  years,
  onAdded,
}: {
  years: string[]
  onAdded: (fy: string) => void
}) {
  const client = useQueryClient()
  const next = (() => {
    const last = Number((years[0] ?? "2025-26").slice(0, 4)) + 1
    return `${last}-${String((last + 1) % 100).padStart(2, "0")}`
  })()
  const add = useMutation({
    mutationFn: () =>
      api("/admin/payroll-rules", { body: { fy: next, from: years[0] } }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["admin", "payroll-rules"] })
      onAdded(next)
    },
    meta: { success: `Added ${next}, copied and unchecked.` },
  })
  return (
    <Button
      variant="outline"
      disabled={add.isPending}
      onClick={() => add.mutate()}
    >
      Add {next}
    </Button>
  )
}

function toSlabs(s: YearRules["tax"]["new"]["slabs"]): Slab[] {
  return s.map((x) => ({
    upTo: x.upTo === null ? "" : String(x.upTo),
    rate: String(x.rate),
  }))
}

function YearEditor({ fy, rules }: { fy: string; rules: YearRules }) {
  const client = useQueryClient()
  const [f, setF] = useState(() => ({
    note: rules.note,
    checked: rules.checked,
    pf: Object.fromEntries(
      Object.entries(rules.pf).map(([k, v]) => [k, String(v)])
    ) as Record<keyof YearRules["pf"], string>,
    esi: Object.fromEntries(
      Object.entries(rules.esi).map(([k, v]) => [k, String(v)])
    ) as Record<keyof YearRules["esi"], string>,
    // Years saved before gratuity and bonus existed start from the defaults.
    gratuity: Object.fromEntries(
      Object.entries(rules.gratuity ?? GRATUITY_DEFAULTS).map(([k, v]) => [
        k,
        String(v),
      ])
    ) as Record<keyof YearRules["gratuity"], string>,
    bonus: Object.fromEntries(
      Object.entries(rules.bonus ?? BONUS_DEFAULTS).map(([k, v]) => [
        k,
        String(v),
      ])
    ) as Record<keyof YearRules["bonus"], string>,
    regimes: (["new", "old"] as const).map((r) => ({
      key: r,
      slabs: toSlabs(rules.tax[r].slabs),
      standardDeduction: String(rules.tax[r].standardDeduction),
      rebateLimit: String(rules.tax[r].rebateLimit),
      rebateMax: String(rules.tax[r].rebateMax),
      marginalRelief: rules.tax[r].marginalRelief,
    })),
    cessRate: String(rules.tax.cessRate),
    surcharge: rules.tax.surcharge.map((s) => ({
      above: String(s.above),
      rate: String(s.rate),
    })),
    pt: Object.entries(rules.pt).map(([state, t]) => ({
      state,
      basis: t.basis,
      deductIn: (t.deductIn ?? []).join(", "),
      slabs: t.slabs.map((s) => ({
        from: String(s.from),
        amount: String(s.amount),
        february: s.february === undefined ? "" : String(s.february),
        women: s.women === undefined ? "" : String(s.women),
      })) as PtSlab[],
    })),
  }))
  const [ptState, setPtState] = useState(f.pt[0]?.state ?? "")
  const save = useMutation({
    mutationFn: () =>
      api(`/admin/payroll-rules/${fy}`, {
        method: "PUT",
        body: {
          checked: f.checked,
          note: f.note,
          pf: Object.fromEntries(
            Object.entries(f.pf).map(([k, v]) => [k, num(v)])
          ),
          esi: Object.fromEntries(
            Object.entries(f.esi).map(([k, v]) => [k, num(v)])
          ),
          gratuity: Object.fromEntries(
            Object.entries(f.gratuity).map(([k, v]) => [k, num(v)])
          ),
          bonus: Object.fromEntries(
            Object.entries(f.bonus).map(([k, v]) => [k, num(v)])
          ),
          tax: {
            ...Object.fromEntries(
              f.regimes.map((r) => [
                r.key,
                {
                  slabs: r.slabs.map((s, i) => ({
                    upTo: i === r.slabs.length - 1 ? null : num(s.upTo),
                    rate: num(s.rate),
                  })),
                  standardDeduction: num(r.standardDeduction),
                  rebateLimit: num(r.rebateLimit),
                  rebateMax: num(r.rebateMax),
                  marginalRelief: r.marginalRelief,
                },
              ])
            ),
            cessRate: num(f.cessRate),
            surcharge: f.surcharge.map((s) => ({
              above: num(s.above),
              rate: num(s.rate),
            })),
          },
          pt: Object.fromEntries(
            f.pt.map((t) => [
              t.state,
              {
                basis: t.basis,
                ...(t.basis === "half_yearly"
                  ? {
                      deductIn: t.deductIn
                        .split(/[,\s]+/)
                        .filter(Boolean)
                        .map(Number),
                    }
                  : {}),
                slabs: t.slabs.map((s) => ({
                  from: num(s.from),
                  amount: num(s.amount),
                  february: opt(s.february),
                  women: opt(s.women),
                })),
              },
            ])
          ),
        },
      }),
    onSuccess: () =>
      client.invalidateQueries({ queryKey: ["admin", "payroll-rules"] }),
    meta: { success: `Payroll rules for ${fy} saved.`, quiet: true },
  })
  const pt = f.pt.find((t) => t.state === ptState)
  const setPt = (next: (typeof f.pt)[number]) =>
    setF({ ...f, pt: f.pt.map((t) => (t.state === next.state ? next : t)) })
  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        save.mutate()
      }}
      data-testid="payroll-rules"
    >
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={rules.checked ? "secondary" : "outline"}>
          {rules.checked
            ? "Checked: payroll runs on these"
            : "Not checked: nobody can run payroll on these"}
        </Badge>
      </div>
      <Card>
        <h2 className="mb-3 text-title-sm text-ink">Provident fund</h2>
        <div className="grid gap-3 sm:grid-cols-3">
          {(
            [
              ["employeeRate", "Employee (%)"],
              ["employerRate", "Employer (%)"],
              ["wageCeiling", "Wage ceiling (₹ a month)"],
              ["epsRate", "Pension share (%)"],
              ["epsWageCeiling", "Pension wage ceiling (₹)"],
            ] as const
          ).map(([k, label]) => (
            <Field key={k} label={label}>
              <TextInput
                type="number"
                step="0.01"
                value={f.pf[k]}
                onChange={(e) =>
                  setF({ ...f, pf: { ...f.pf, [k]: e.target.value } })
                }
              />
            </Field>
          ))}
        </div>
      </Card>
      <Card>
        <h2 className="mb-3 text-title-sm text-ink">State insurance (ESI)</h2>
        <div className="grid gap-3 sm:grid-cols-3">
          {(
            [
              ["grossCeiling", "Gross ceiling (₹ a month)"],
              ["employeeRate", "Employee (%)"],
              ["employerRate", "Employer (%)"],
            ] as const
          ).map(([k, label]) => (
            <Field key={k} label={label}>
              <TextInput
                type="number"
                step="0.01"
                value={f.esi[k]}
                onChange={(e) =>
                  setF({ ...f, esi: { ...f.esi, [k]: e.target.value } })
                }
              />
            </Field>
          ))}
        </div>
      </Card>
      <Card>
        <h2 className="mb-3 text-title-sm text-ink">Gratuity</h2>
        <div className="grid gap-3 sm:grid-cols-3">
          {(
            [
              ["daysPerYear", "Days' wages a year (15)"],
              ["monthDays", "Days in a month (26)"],
              ["minYears", "Years before it's paid (5)"],
              ["cap", "Most paid (₹)"],
              ["taxFree", "Tax-free up to (₹)"],
            ] as const
          ).map(([k, label]) => (
            <Field key={k} label={label}>
              <TextInput
                type="number"
                step="0.01"
                value={f.gratuity[k]}
                onChange={(e) =>
                  setF({
                    ...f,
                    gratuity: { ...f.gratuity, [k]: e.target.value },
                  })
                }
              />
            </Field>
          ))}
        </div>
      </Card>
      <Card>
        <h2 className="mb-3 text-title-sm text-ink">Statutory bonus</h2>
        <div className="grid gap-3 sm:grid-cols-3">
          {(
            [
              ["eligibleWage", "Covered up to (₹ a month)"],
              ["wageCap", "Worked on at most (₹ a month)"],
              ["minPercent", "Least (%)"],
              ["maxPercent", "Most (%)"],
              ["minDays", "Days worked to qualify"],
              ["minAmount", "Least bonus (₹)"],
            ] as const
          ).map(([k, label]) => (
            <Field key={k} label={label}>
              <TextInput
                type="number"
                step="0.01"
                value={f.bonus[k]}
                onChange={(e) =>
                  setF({ ...f, bonus: { ...f.bonus, [k]: e.target.value } })
                }
              />
            </Field>
          ))}
        </div>
      </Card>
      {f.regimes.map((r, ri) => {
        const setR = (next: typeof r) =>
          setF({
            ...f,
            regimes: f.regimes.map((x, j) => (j === ri ? next : x)),
          })
        return (
          <Card key={r.key}>
            <h2 className="mb-3 text-title-sm text-ink">
              Income tax, {r.key === "new" ? "new regime" : "old regime"}
            </h2>
            <div className="grid gap-2">
              {r.slabs.map((s, i) => (
                <div
                  key={i}
                  className="flex flex-wrap items-end gap-2"
                  data-testid={`slab-${r.key}`}
                >
                  <Field
                    label={i === r.slabs.length - 1 ? "And above" : "Up to (₹)"}
                  >
                    <TextInput
                      type="number"
                      className="w-40"
                      disabled={i === r.slabs.length - 1}
                      value={i === r.slabs.length - 1 ? "" : s.upTo}
                      onChange={(e) =>
                        setR({
                          ...r,
                          slabs: r.slabs.map((x, j) =>
                            j === i ? { ...x, upTo: e.target.value } : x
                          ),
                        })
                      }
                    />
                  </Field>
                  <Field label="Rate (%)">
                    <TextInput
                      type="number"
                      className="w-24"
                      value={s.rate}
                      onChange={(e) =>
                        setR({
                          ...r,
                          slabs: r.slabs.map((x, j) =>
                            j === i ? { ...x, rate: e.target.value } : x
                          ),
                        })
                      }
                    />
                  </Field>
                  {r.slabs.length > 1 && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        setR({ ...r, slabs: r.slabs.filter((_, j) => j !== i) })
                      }
                    >
                      Remove
                    </Button>
                  )}
                </div>
              ))}
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="justify-self-start"
                onClick={() =>
                  setR({
                    ...r,
                    slabs: [
                      ...r.slabs.slice(0, -1),
                      { upTo: "", rate: "" },
                      r.slabs.at(-1)!,
                    ],
                  })
                }
              >
                Add a slab
              </Button>
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              <Field label="Standard deduction (₹)">
                <TextInput
                  type="number"
                  value={r.standardDeduction}
                  onChange={(e) =>
                    setR({ ...r, standardDeduction: e.target.value })
                  }
                />
              </Field>
              <Field label="Rebate up to taxable income (₹)">
                <TextInput
                  type="number"
                  value={r.rebateLimit}
                  onChange={(e) => setR({ ...r, rebateLimit: e.target.value })}
                />
              </Field>
              <Field label="Most rebate (₹)">
                <TextInput
                  type="number"
                  value={r.rebateMax}
                  onChange={(e) => setR({ ...r, rebateMax: e.target.value })}
                />
              </Field>
            </div>
            <div className="mt-2">
              <Check
                label="Marginal relief just over the rebate limit"
                checked={r.marginalRelief}
                onCheckedChange={(v) => setR({ ...r, marginalRelief: v })}
              />
            </div>
          </Card>
        )
      })}
      <Card>
        <h2 className="mb-3 text-title-sm text-ink">Cess and surcharge</h2>
        <div className="grid gap-2">
          <div className="max-w-40">
            <Field label="Cess (%)">
              <TextInput
                type="number"
                value={f.cessRate}
                onChange={(e) => setF({ ...f, cessRate: e.target.value })}
              />
            </Field>
          </div>
          {f.surcharge.map((s, i) => (
            <div key={i} className="flex flex-wrap items-end gap-2">
              <Field label="Taxable income above (₹)">
                <TextInput
                  type="number"
                  className="w-44"
                  value={s.above}
                  onChange={(e) =>
                    setF({
                      ...f,
                      surcharge: f.surcharge.map((x, j) =>
                        j === i ? { ...x, above: e.target.value } : x
                      ),
                    })
                  }
                />
              </Field>
              <Field label="Surcharge (%)">
                <TextInput
                  type="number"
                  className="w-24"
                  value={s.rate}
                  onChange={(e) =>
                    setF({
                      ...f,
                      surcharge: f.surcharge.map((x, j) =>
                        j === i ? { ...x, rate: e.target.value } : x
                      ),
                    })
                  }
                />
              </Field>
            </div>
          ))}
        </div>
      </Card>
      <Card>
        <h2 className="mb-3 text-title-sm text-ink">
          Professional tax by state
        </h2>
        <div className="flex flex-wrap items-end gap-2">
          <SelectInput
            aria-label="State"
            className="w-full sm:w-60"
            value={ptState}
            onChange={(e) => setPtState(e.target.value)}
          >
            {f.pt.map((t) => (
              <option key={t.state} value={t.state}>
                {t.state}
              </option>
            ))}
          </SelectInput>
          <SelectInput
            aria-label="Add a state"
            className="w-full sm:w-60"
            value=""
            onChange={(e) => {
              const state = e.target.value
              if (!state) return
              setF({
                ...f,
                pt: [
                  ...f.pt,
                  {
                    state,
                    basis: "monthly",
                    deductIn: "",
                    slabs: [
                      { from: "0", amount: "0", february: "", women: "" },
                    ],
                  },
                ],
              })
              setPtState(state)
            }}
          >
            <option value="">Add a state…</option>
            {INDIAN_STATES.filter(
              (st) => !f.pt.some((t) => t.state === st)
            ).map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </SelectInput>
        </div>
        {pt && (
          <div className="mt-3 grid gap-2" data-testid="pt-state">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Worked on">
                <SelectInput
                  value={pt.basis}
                  onChange={(e) =>
                    setPt({
                      ...pt,
                      basis: e.target.value as "monthly" | "half_yearly",
                    })
                  }
                >
                  <option value="monthly">The month&apos;s gross</option>
                  <option value="half_yearly">
                    Six months&apos; gross, twice a year
                  </option>
                </SelectInput>
              </Field>
              {pt.basis === "half_yearly" && (
                <Field label="Deducted in months (1–12)" help="Like 9, 3">
                  <TextInput
                    value={pt.deductIn}
                    onChange={(e) => setPt({ ...pt, deductIn: e.target.value })}
                  />
                </Field>
              )}
            </div>
            {pt.slabs.map((s, i) => (
              <div key={i} className="flex flex-wrap items-end gap-2">
                {(
                  [
                    ["from", "From gross (₹)"],
                    ["amount", "Tax (₹)"],
                    ["february", "In February"],
                    ["women", "For women"],
                  ] as const
                ).map(([k, label]) => (
                  <Field key={k} label={label}>
                    <TextInput
                      type="number"
                      className="w-32"
                      value={s[k]}
                      onChange={(e) =>
                        setPt({
                          ...pt,
                          slabs: pt.slabs.map((x, j) =>
                            j === i ? { ...x, [k]: e.target.value } : x
                          ),
                        })
                      }
                    />
                  </Field>
                ))}
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    setPt({ ...pt, slabs: pt.slabs.filter((_, j) => j !== i) })
                  }
                >
                  Remove
                </Button>
              </div>
            ))}
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  setPt({
                    ...pt,
                    slabs: [
                      ...pt.slabs,
                      { from: "", amount: "", february: "", women: "" },
                    ],
                  })
                }
              >
                Add a slab
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => {
                  setF({ ...f, pt: f.pt.filter((t) => t.state !== pt.state) })
                  setPtState(
                    f.pt.find((t) => t.state !== pt.state)?.state ?? ""
                  )
                }}
              >
                Remove {pt.state}
              </Button>
            </div>
          </div>
        )}
      </Card>
      <Card>
        <div className="grid gap-3">
          <Field label="Note" help="Where these came from, or what changed.">
            <TextArea
              rows={2}
              value={f.note}
              onChange={(e) => setF({ ...f, note: e.target.value })}
            />
          </Field>
          <Check
            label="I've checked every figure against the current notifications; payroll may run on them"
            checked={f.checked}
            onCheckedChange={(v) => setF({ ...f, checked: v })}
          />
          {save.error && (
            <FormMessage message={{ text: save.error.message, kind: "err" }} />
          )}
          <div>
            <Button type="submit" disabled={save.isPending}>
              Save {fy}
            </Button>
          </div>
        </div>
      </Card>
    </form>
  )
}
