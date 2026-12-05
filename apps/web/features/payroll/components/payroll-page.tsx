"use client"

import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query"
import {
  INDIAN_STATES,
  payrollYear,
  type SalaryComponent,
} from "@workspace/judge"
import { useState } from "react"

import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@workspace/ui/components/tabs"

import { ConfirmButton } from "@/components/confirm"
import { EditorSheet } from "@/components/editor-sheet"
import {
  Check,
  Field,
  FormMessage,
  SelectInput,
  TextInput,
} from "@/components/form"
import {
  Card,
  Loading,
  PageTitle,
  Pager,
  Table,
} from "@/features/admin/components/shell"
import type {
  listStaffPay,
  listStructures,
  payrollSettings,
} from "@/features/payroll/setup"
import { api } from "@/lib/api/client"
import type { ApiResult } from "@/lib/api/types"
import { useDebounced } from "@/lib/use-debounced"

import { RunsTab } from "./runs"
import { GratuityDialog } from "./gratuity"
import { YearEndTab } from "./year-end"

type Structures = ApiResult<typeof listStructures>
type Structure = Structures["structures"][number]
type Staff = ApiResult<typeof listStaffPay>
type Person = Staff["items"][number]
type Settings = ApiResult<typeof payrollSettings>

const rs = (n: number) => `₹${n.toLocaleString("en-IN")}`

/** Manage › Payroll: staff pay, salary structures and the settings. */
export function PayrollPage({ slug }: { slug: string }) {
  return (
    <div className="grid min-w-0 gap-4 *:min-w-0">
      <PageTitle>Payroll</PageTitle>
      <Tabs defaultValue="runs" className="min-w-0">
        <TabsList>
          <TabsTrigger value="runs">Months</TabsTrigger>
          <TabsTrigger value="staff">Staff pay</TabsTrigger>
          <TabsTrigger value="structures">Structures</TabsTrigger>
          <TabsTrigger value="year-end">Year end</TabsTrigger>
          <TabsTrigger value="settings">Settings</TabsTrigger>
        </TabsList>
        <TabsContent value="runs" className="min-w-0 pt-4">
          <RunsTab slug={slug} />
        </TabsContent>
        <TabsContent value="staff" className="min-w-0 pt-4">
          <StaffTab slug={slug} />
        </TabsContent>
        <TabsContent value="structures" className="min-w-0 pt-4">
          <StructuresTab slug={slug} />
        </TabsContent>
        <TabsContent value="year-end" className="min-w-0 pt-4">
          <YearEndTab slug={slug} />
        </TabsContent>
        <TabsContent value="settings" className="min-w-0 pt-4">
          <SettingsTab slug={slug} />
        </TabsContent>
      </Tabs>
    </div>
  )
}

/* ---------- staff pay ---------- */

function StaffTab({ slug }: { slug: string }) {
  const [q, setQ] = useState("")
  const [page, setPage] = useState(1)
  const search = useDebounced(q)
  const { data, error, isPlaceholderData } = useQuery({
    queryKey: ["org", slug, "payroll", "staff", search, page],
    queryFn: () =>
      api<Staff>(
        `/orgs/${slug}/payroll/staff?page=${page}${search ? `&q=${encodeURIComponent(search)}` : ""}`
      ),
    placeholderData: keepPreviousData,
  })
  const structures = useQuery({
    queryKey: ["org", slug, "payroll", "structures"],
    queryFn: () => api<Structures>(`/orgs/${slug}/payroll/structures`),
  })
  const [editing, setEditing] = useState<Person | null>(null)
  const [gratuityFor, setGratuityFor] = useState<Person | null>(null)
  if (!data || !structures.data)
    return <Loading error={error ?? structures.error} />
  return (
    <div className="grid min-w-0 gap-3 *:min-w-0">
      {structures.data.structures.length === 0 && (
        <p className="text-body-sm text-body">
          Add a salary structure first, under Structures.
        </p>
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
            "Structure",
            "Gross a month",
            "Regime",
            "Bank",
            "",
          ]}
        >
          {data.items.map((p) => (
            <tr key={p.id} data-testid="payroll-staff">
              <td>
                <span className="text-ink">{p.name}</span>
                <span className="block text-caption">{p.email}</span>
              </td>
              <td>
                {p.pay ? (
                  <>
                    {p.pay.structure}
                    {!p.pay.active && (
                      <Badge variant="outline" className="ml-2">
                        Not paid
                      </Badge>
                    )}
                  </>
                ) : (
                  <span className="text-caption">No pay set</span>
                )}
              </td>
              <td className="tabular-nums">
                {p.pay?.gross != null ? rs(p.pay.gross) : "—"}
              </td>
              <td>{p.pay ? (p.pay.regime === "new" ? "New" : "Old") : "—"}</td>
              <td className="text-caption tabular-nums">
                {p.pay?.account || "—"}
              </td>
              <td className="text-right">
                {data.can.prepare && structures.data.structures.length > 0 && (
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`Set ${p.name}'s pay`}
                    onClick={() => setEditing(p)}
                  >
                    {p.pay ? "Edit" : "Set pay"}
                  </Button>
                )}
                {data.can.prepare && p.pay && (
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`Gratuity for ${p.name}`}
                    onClick={() => setGratuityFor(p)}
                  >
                    Gratuity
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
      {gratuityFor && (
        <GratuityDialog
          slug={slug}
          staffId={gratuityFor.id}
          name={gratuityFor.name}
          onDone={() => setGratuityFor(null)}
        />
      )}
      {editing && (
        <PaySheet
          slug={slug}
          person={editing}
          structures={structures.data.structures}
          onDone={() => setEditing(null)}
        />
      )}
    </div>
  )
}

function PaySheet({
  slug,
  person,
  structures,
  onDone,
}: {
  slug: string
  person: Person
  structures: Structure[]
  onDone: () => void
}) {
  const client = useQueryClient()
  const p = person.pay
  const [f, setF] = useState({
    structureId: p?.structureId ?? structures[0]!.id,
    amounts: Object.fromEntries(
      Object.entries(p?.amounts ?? {}).map(([k, v]) => [k, String(v)])
    ) as Record<string, string>,
    regime: p?.regime ?? "new",
    declared: String(p?.declared ?? 0),
    gender: p?.gender ?? "",
    pan: "",
    account: "",
    ifsc: p?.ifsc ?? "",
    uan: "",
    esiNumber: "",
    fromDate: p?.fromDate ?? new Date().toISOString().slice(0, 10),
    active: p?.active ?? true,
    priorFy: p?.prior?.fy ?? "",
    priorTaxable: String(p?.prior?.taxable ?? 0),
    priorTds: String(p?.prior?.tds ?? 0),
  })
  const thisYear = payrollYear(new Date().toISOString().slice(0, 7))
  const lastYear = `${Number(thisYear.slice(0, 4)) - 1}-${thisYear.slice(2, 4)}`
  const structure = structures.find((s) => s.id === f.structureId)
  const fixed = (structure?.components ?? []).filter((c) => c.calc === "fixed")
  const save = useMutation({
    mutationFn: () =>
      api(`/orgs/${slug}/payroll/staff/${person.id}`, {
        method: "PUT",
        body: {
          ...f,
          amounts: Object.fromEntries(
            fixed.map((c) => [c.key, Number(f.amounts[c.key] || 0)])
          ),
          declared: Number(f.declared || 0),
          priorTaxable: f.priorFy ? Number(f.priorTaxable || 0) : 0,
          priorTds: f.priorFy ? Number(f.priorTds || 0) : 0,
        },
      }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["org", slug, "payroll"] })
      onDone()
    },
    meta: { success: "Pay saved.", quiet: true },
  })
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) =>
    setF({ ...f, [k]: e.target.value })
  const sealed = (
    k: "pan" | "account" | "uan" | "esiNumber",
    label: string,
    help: string
  ) => (
    <Field
      label={label}
      help={p?.[k] ? `On file: ${p[k]}. Leave empty to keep it.` : help}
    >
      <TextInput value={f[k]} onChange={set(k)} autoComplete="off" />
    </Field>
  )
  return (
    <EditorSheet
      title={`${person.name}'s pay`}
      onSubmit={() => save.mutate()}
      onClose={onDone}
      submitLabel="Save"
      submitDisabled={save.isPending}
      error={save.error?.message ?? null}
      testId="pay-sheet"
    >
      <div className="grid gap-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Salary structure">
            <SelectInput value={f.structureId} onChange={set("structureId")}>
              {structures.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </SelectInput>
          </Field>
          <Field label="From">
            <TextInput
              type="date"
              value={f.fromDate}
              onChange={set("fromDate")}
            />
          </Field>
        </div>
        <fieldset className="grid gap-3 sm:grid-cols-2">
          <legend className="mb-1 text-body-sm text-ink">
            Monthly amounts (₹)
          </legend>
          {fixed.map((c) => (
            <Field
              key={c.key}
              label={`${c.name}${c.type === "deduction" ? " (deducted)" : ""}`}
            >
              <TextInput
                type="number"
                min={0}
                value={f.amounts[c.key] ?? ""}
                onChange={(e) =>
                  setF({
                    ...f,
                    amounts: { ...f.amounts, [c.key]: e.target.value },
                  })
                }
              />
            </Field>
          ))}
        </fieldset>
        <p className="text-caption">
          {(structure?.components ?? [])
            .filter((c) => c.calc === "percent_of_basic")
            .map((c) => `${c.name}: ${c.percent}% of Basic`)
            .join(" · ")}
        </p>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Tax regime">
            <SelectInput value={f.regime} onChange={set("regime")}>
              <option value="new">New (the default)</option>
              <option value="old">Old</option>
            </SelectInput>
          </Field>
          {f.regime === "old" && (
            <Field
              label="Declared deductions (₹ a year)"
              help="80C, 80D and the like."
            >
              <TextInput
                type="number"
                min={0}
                value={f.declared}
                onChange={set("declared")}
              />
            </Field>
          )}
          <Field
            label="Gender"
            help="Some states' professional tax differs for women."
          >
            <SelectInput value={f.gender} onChange={set("gender")}>
              <option value="">Not given</option>
              <option value="female">Female</option>
              <option value="male">Male</option>
              <option value="other">Other</option>
            </SelectInput>
          </Field>
        </div>
        <div className="grid gap-3">
          <p className="text-body-sm text-body">
            Pay earlier in the financial year, before payroll here: months paid
            outside GretLab, or a previous employer&apos;s (as declared). It
            counts toward that year&apos;s tax, so the deduction each month is
            right.
          </p>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Financial year">
              <SelectInput value={f.priorFy} onChange={set("priorFy")}>
                <option value="">None</option>
                {[thisYear, lastYear]
                  .concat(
                    f.priorFy && ![thisYear, lastYear].includes(f.priorFy)
                      ? [f.priorFy]
                      : []
                  )
                  .map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
              </SelectInput>
            </Field>
            <Field label="Taxable pay (₹)">
              <TextInput
                type="number"
                min={0}
                disabled={!f.priorFy}
                value={f.priorTaxable}
                onChange={set("priorTaxable")}
              />
            </Field>
            <Field label="TDS deducted (₹)">
              <TextInput
                type="number"
                min={0}
                disabled={!f.priorFy}
                value={f.priorTds}
                onChange={set("priorTds")}
              />
            </Field>
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {sealed("pan", "PAN", "Like ABCDE1234F.")}
          {sealed("uan", "UAN (PF)", "12 digits.")}
          {sealed("account", "Bank account number", "Salaries are paid here.")}
          <Field label="IFSC">
            <TextInput
              value={f.ifsc}
              onChange={set("ifsc")}
              placeholder="SBIN0001234"
            />
          </Field>
          {sealed("esiNumber", "ESI number", "10 or 17 digits, if covered.")}
        </div>
        <Check
          label="Paid in monthly payroll"
          checked={f.active}
          onCheckedChange={(v) => setF({ ...f, active: v })}
        />
        <p className="text-caption">
          PAN, account, UAN and ESI numbers are stored sealed and shown only as
          their last four characters.
        </p>
      </div>
    </EditorSheet>
  )
}

/* ---------- structures ---------- */

const STARTER: SalaryComponent[] = [
  {
    key: "basic",
    name: "Basic",
    type: "earning",
    calc: "fixed",
    pf: true,
    esi: true,
    taxable: true,
    prorated: true,
  },
  {
    key: "da",
    name: "Dearness allowance",
    type: "earning",
    calc: "percent_of_basic",
    percent: 0,
    pf: true,
    esi: true,
    taxable: true,
    prorated: true,
  },
  {
    key: "hra",
    name: "House rent allowance",
    type: "earning",
    calc: "percent_of_basic",
    percent: 40,
    pf: false,
    esi: true,
    taxable: true,
    prorated: true,
  },
  {
    key: "special",
    name: "Special allowance",
    type: "earning",
    calc: "fixed",
    pf: false,
    esi: true,
    taxable: true,
    prorated: true,
  },
]

function StructuresTab({ slug }: { slug: string }) {
  const client = useQueryClient()
  const key = ["org", slug, "payroll", "structures"]
  const { data, error } = useQuery({
    queryKey: key,
    queryFn: () => api<Structures>(`/orgs/${slug}/payroll/structures`),
  })
  const [editing, setEditing] = useState<Structure | "new" | null>(null)
  const remove = useMutation({
    mutationFn: (id: string) =>
      api(`/orgs/${slug}/payroll/structures/${id}`, { method: "DELETE" }),
    onSuccess: () => client.invalidateQueries({ queryKey: key }),
    meta: { success: "Structure deleted." },
  })
  if (!data) return <Loading error={error} />
  return (
    <div className="grid min-w-0 gap-3 *:min-w-0">
      {data.can.prepare && (
        <div>
          <Button onClick={() => setEditing("new")}>Add a structure</Button>
        </div>
      )}
      {data.structures.length === 0 ? (
        <p className="text-body-sm text-body">No structures yet.</p>
      ) : (
        data.structures.map((s) => (
          <Card key={s.id}>
            <div className="grid gap-2" data-testid="salary-structure">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="font-medium text-body text-ink">{s.name}</h3>
                <span className="text-caption">
                  {s.staff} {s.staff === 1 ? "person" : "people"}
                </span>
              </div>
              <p className="text-caption">
                {s.components
                  .map(
                    (c) =>
                      `${c.name}${c.calc === "percent_of_basic" ? ` (${c.percent}% of Basic)` : ""}${c.type === "deduction" ? " (deducted)" : ""}`
                  )
                  .join(" · ")}
              </p>
              {data.can.prepare && (
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setEditing(s)}
                  >
                    Edit
                  </Button>
                  {s.staff === 0 && (
                    <ConfirmButton
                      size="sm"
                      variant="ghost"
                      title={`Delete ${s.name}?`}
                      description="Nobody is paid by it. This can't be undone."
                      confirmLabel="Delete structure"
                      onConfirm={() => remove.mutate(s.id)}
                    >
                      Delete
                    </ConfirmButton>
                  )}
                </div>
              )}
            </div>
          </Card>
        ))
      )}
      {editing && (
        <StructureSheet
          slug={slug}
          structure={editing === "new" ? null : editing}
          onDone={() => setEditing(null)}
        />
      )}
    </div>
  )
}

function StructureSheet({
  slug,
  structure,
  onDone,
}: {
  slug: string
  structure: Structure | null
  onDone: () => void
}) {
  const client = useQueryClient()
  const [name, setName] = useState(structure?.name ?? "")
  const [rows, setRows] = useState<
    (SalaryComponent & { percentText: string })[]
  >(() =>
    (structure?.components ?? STARTER).map((c) => ({
      ...c,
      percentText: c.percent === undefined ? "" : String(c.percent),
    }))
  )
  const save = useMutation({
    mutationFn: () => {
      const body = {
        name,
        components: rows.map(({ percentText, ...c }) => ({
          ...c,
          percent:
            c.calc === "percent_of_basic"
              ? Number(percentText || 0)
              : undefined,
        })),
      }
      return structure
        ? api(`/orgs/${slug}/payroll/structures/${structure.id}`, {
            method: "PUT",
            body,
          })
        : api(`/orgs/${slug}/payroll/structures`, { body })
    },
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["org", slug, "payroll"] })
      onDone()
    },
    meta: { success: "Structure saved.", quiet: true },
  })
  const setRow = (i: number, patch: Partial<(typeof rows)[number]>) =>
    setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)))
  return (
    <EditorSheet
      title={structure ? `Edit ${structure.name}` : "Add a salary structure"}
      onSubmit={() => save.mutate()}
      onClose={onDone}
      submitLabel="Save"
      submitDisabled={save.isPending || !name.trim()}
      error={save.error?.message ?? null}
      testId="structure-sheet"
      width="52rem"
    >
      <div className="grid gap-3">
        <Field label="Name" help="Like Teaching staff, or Office staff.">
          <TextInput value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        {rows.map((r, i) => (
          <Card key={i}>
            <div className="grid gap-2" data-testid="structure-component">
              <div className="grid gap-2 sm:grid-cols-4">
                <Field label="Name">
                  <TextInput
                    value={r.name}
                    onChange={(e) => setRow(i, { name: e.target.value })}
                  />
                </Field>
                <Field label="Key">
                  <TextInput
                    value={r.key}
                    disabled={r.key === "basic"}
                    onChange={(e) => setRow(i, { key: e.target.value })}
                  />
                </Field>
                <Field label="Is">
                  <SelectInput
                    value={r.type}
                    disabled={r.key === "basic"}
                    onChange={(e) =>
                      setRow(i, {
                        type: e.target.value as SalaryComponent["type"],
                      })
                    }
                  >
                    <option value="earning">Earning</option>
                    <option value="deduction">Deduction</option>
                  </SelectInput>
                </Field>
                <Field label="Amount">
                  <SelectInput
                    value={r.calc}
                    disabled={r.key === "basic"}
                    onChange={(e) =>
                      setRow(i, {
                        calc: e.target.value as SalaryComponent["calc"],
                      })
                    }
                  >
                    <option value="fixed">Fixed, per person</option>
                    <option value="percent_of_basic">% of Basic</option>
                  </SelectInput>
                </Field>
              </div>
              {r.calc === "percent_of_basic" && (
                <div className="max-w-40">
                  <Field label="% of Basic">
                    <TextInput
                      type="number"
                      value={r.percentText}
                      onChange={(e) =>
                        setRow(i, { percentText: e.target.value })
                      }
                    />
                  </Field>
                </div>
              )}
              <div className="flex flex-wrap gap-4">
                <Check
                  label="Counts for PF"
                  checked={r.pf}
                  onCheckedChange={(v) => setRow(i, { pf: v })}
                />
                <Check
                  label="Counts for ESI"
                  checked={r.esi}
                  onCheckedChange={(v) => setRow(i, { esi: v })}
                />
                <Check
                  label="Taxable"
                  checked={r.taxable}
                  onCheckedChange={(v) => setRow(i, { taxable: v })}
                />
                <Check
                  label="Reduced for unpaid days"
                  checked={r.prorated}
                  onCheckedChange={(v) => setRow(i, { prorated: v })}
                />
                {r.key !== "basic" && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setRows(rows.filter((_, j) => j !== i))}
                  >
                    Remove
                  </Button>
                )}
              </div>
            </div>
          </Card>
        ))}
        <Button
          type="button"
          variant="outline"
          className="justify-self-start"
          onClick={() =>
            setRows([
              ...rows,
              {
                key: `part_${rows.length + 1}`,
                name: "",
                type: "earning",
                calc: "fixed",
                pf: false,
                esi: true,
                taxable: true,
                prorated: true,
                percentText: "",
              },
            ])
          }
        >
          Add a component
        </Button>
      </div>
    </EditorSheet>
  )
}

/* ---------- settings ---------- */

function SettingsTab({ slug }: { slug: string }) {
  const { data, error } = useQuery({
    queryKey: ["org", slug, "payroll", "settings"],
    queryFn: () => api<Settings>(`/orgs/${slug}/payroll/settings`),
  })
  if (!data) return <Loading error={error} />
  return <SettingsForm slug={slug} data={data} />
}

function SettingsForm({ slug, data }: { slug: string; data: Settings }) {
  const client = useQueryClient()
  const [f, setF] = useState({
    state: data.settings.state,
    pfBasis: data.settings.pfBasis,
    payDay: String(data.settings.payDay),
    debitAccount: "",
    tan: data.settings.tan,
    employerPan: data.settings.employerPan,
    bonusEnabled: data.settings.bonusEnabled,
    bonusPercent: String(data.settings.bonusPercent),
  })
  const save = useMutation({
    mutationFn: () =>
      api(`/orgs/${slug}/payroll/settings`, {
        method: "PUT",
        body: {
          ...f,
          payDay: Number(f.payDay || 1),
          bonusPercent: Number(f.bonusPercent || 8.33),
        },
      }),
    onSuccess: () => {
      void client.invalidateQueries({
        queryKey: ["org", slug, "payroll", "settings"],
      })
      setF({ ...f, debitAccount: "" })
    },
    meta: { success: "Payroll settings saved." },
  })
  const disabled = !data.can.prepare
  return (
    <Card>
      <form
        className="grid max-w-xl gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          save.mutate()
        }}
        data-testid="payroll-settings"
      >
        <Field
          label="State"
          help="Professional tax follows this state's table."
        >
          <SelectInput
            value={f.state}
            disabled={disabled}
            onChange={(e) => setF({ ...f, state: e.target.value })}
          >
            <option value="">Not set (no professional tax)</option>
            {INDIAN_STATES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </SelectInput>
        </Field>
        <Field label="PF is worked on">
          <SelectInput
            value={f.pfBasis}
            disabled={disabled}
            onChange={(e) =>
              setF({ ...f, pfBasis: e.target.value as "ceiling" | "full" })
            }
          >
            <option value="ceiling">Wages up to the ceiling</option>
            <option value="full">Full wages</option>
          </SelectInput>
        </Field>
        <Field label="Pay day" help="The day of the month salaries are paid.">
          <TextInput
            type="number"
            min={1}
            max={31}
            value={f.payDay}
            disabled={disabled}
            onChange={(e) => setF({ ...f, payDay: e.target.value })}
          />
        </Field>
        <Field
          label="Account salaries are paid from"
          help={
            data.settings.debitAccount
              ? `On file: ${data.settings.debitAccount}. Leave empty to keep it.`
              : "Your institution's account, for the bank transfer file."
          }
        >
          <TextInput
            value={f.debitAccount}
            disabled={disabled}
            autoComplete="off"
            onChange={(e) => setF({ ...f, debitAccount: e.target.value })}
          />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="TAN" help="For Form 16 and the 24Q data.">
            <TextInput
              value={f.tan}
              disabled={disabled}
              placeholder="BLRA12345B"
              onChange={(e) => setF({ ...f, tan: e.target.value })}
            />
          </Field>
          <Field label="Institution's PAN">
            <TextInput
              value={f.employerPan}
              disabled={disabled}
              placeholder="AAATN1234F"
              onChange={(e) => setF({ ...f, employerPan: e.target.value })}
            />
          </Field>
        </div>
        <Check
          label="Statutory bonus"
          checked={f.bonusEnabled}
          disabled={disabled}
          onCheckedChange={(v) => setF({ ...f, bonusEnabled: v })}
        />
        <p className="text-caption">
          For organizations the Payment of Bonus Act covers (coaching
          institutes, companies). Not-for-profit educational institutions are
          outside it.
        </p>
        {f.bonusEnabled && (
          <Field label="This year's bonus (%)" help="Between 8.33% and 20%.">
            <TextInput
              type="number"
              step="0.01"
              min={8.33}
              max={20}
              value={f.bonusPercent}
              disabled={disabled}
              onChange={(e) => setF({ ...f, bonusPercent: e.target.value })}
            />
          </Field>
        )}
        {save.error && (
          <FormMessage message={{ text: save.error.message, kind: "err" }} />
        )}
        {!disabled && (
          <div>
            <Button type="submit" disabled={save.isPending}>
              Save
            </Button>
          </div>
        )}
      </form>
    </Card>
  )
}
