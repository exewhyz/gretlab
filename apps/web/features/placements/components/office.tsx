"use client"

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { lakh } from "@workspace/judge"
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
import {
  RadioGroup,
  RadioGroupItem,
} from "@workspace/ui/components/radio-group"
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@workspace/ui/components/tabs"

import { ConfirmButton } from "@/components/confirm"
import { Field, FormMessage, TextArea, TextInput } from "@/components/form"
import {
  Card,
  Loading,
  PageTitle,
  Table,
} from "@/features/admin/components/shell"
import type {
  listCompanies,
  listDrives,
  placementSettings,
} from "@/features/placements/server"
import { api } from "@/lib/api/client"
import type { ApiResult } from "@/lib/api/types"
import { formatDate } from "@/lib/format"
import { orgPages } from "@/lib/paths"

import { RecordTab } from "./office-record"
import { StudentsTab } from "./office-students"

type Drives = ApiResult<typeof listDrives>
type Companies = ApiResult<typeof listCompanies>
type Settings = ApiResult<typeof placementSettings>

export const STATUS: Record<string, string> = {
  draft: "Draft",
  open: "Open",
  closed: "Closed",
  completed: "Completed",
}

export const pay = (d: {
  kind: string
  ctc: number
  stipend: number | null
}) =>
  d.kind === "internship"
    ? d.stipend
      ? `₹${d.stipend.toLocaleString("en-IN")} a month`
      : "Unpaid"
    : lakh(d.ctc)

/** Manage › Placements: drives, companies and the offer policy. */
export function PlacementsOffice({ slug }: { slug: string }) {
  return (
    <div className="grid min-w-0 gap-4 *:min-w-0">
      <PageTitle>Placements</PageTitle>
      <Tabs defaultValue="drives">
        <TabsList>
          <TabsTrigger value="drives">Drives</TabsTrigger>
          <TabsTrigger value="students">Students</TabsTrigger>
          <TabsTrigger value="companies">Companies</TabsTrigger>
          <TabsTrigger value="record">Record</TabsTrigger>
          <TabsTrigger value="settings">Offer policy</TabsTrigger>
        </TabsList>
        <TabsContent value="drives" className="pt-4">
          <DrivesTab slug={slug} />
        </TabsContent>
        <TabsContent value="students" className="pt-4">
          <StudentsTab slug={slug} />
        </TabsContent>
        <TabsContent value="companies" className="pt-4">
          <CompaniesTab slug={slug} />
        </TabsContent>
        <TabsContent value="record" className="pt-4">
          <RecordTab slug={slug} />
        </TabsContent>
        <TabsContent value="settings" className="pt-4">
          <SettingsTab slug={slug} />
        </TabsContent>
      </Tabs>
    </div>
  )
}

function DrivesTab({ slug }: { slug: string }) {
  const { data, error } = useQuery({
    queryKey: ["org", slug, "placements", "drives"],
    queryFn: () => api<Drives>(`/orgs/${slug}/placements/drives`),
  })
  if (!data) return <Loading error={error} />
  return (
    <div className="grid gap-3">
      {data.can.drives && (
        <div>
          <Link
            href={orgPages(slug).manage("/placements/drives/new")}
            className="inline-flex h-9 items-center rounded-md bg-primary px-4 text-body-sm font-medium text-primary-foreground"
          >
            New drive
          </Link>
        </div>
      )}
      {data.drives.length === 0 ? (
        <p className="text-body-sm text-body">
          No drives yet. Add the company first, then its drive.
        </p>
      ) : (
        <Table
          headers={[
            "Drive",
            "Package",
            "Applications",
            "Status",
            "Applicants",
            "Offers",
          ]}
        >
          {data.drives.map((d) => (
            <tr key={d.id} data-testid="placement-drive">
              <td>
                <Link
                  className="font-medium text-ink underline-offset-2 hover:underline"
                  href={orgPages(slug).manage(`/placements/drives/${d.id}`)}
                >
                  {d.company}: {d.title}
                </Link>
                <span className="block text-caption">
                  {d.kind === "internship" ? "Internship" : "Full time"} ·{" "}
                  {d.rounds} {d.rounds === 1 ? "round" : "rounds"}
                </span>
              </td>
              <td className="tabular-nums">{pay(d)}</td>
              <td className="text-caption">
                {formatDate(d.opensAt)} – {formatDate(d.closesAt)}
              </td>
              <td>
                <Badge variant={d.status === "open" ? "secondary" : "outline"}>
                  {STATUS[d.status]}
                </Badge>
              </td>
              <td className="tabular-nums">{d.applicants}</td>
              <td className="tabular-nums">{d.offers}</td>
            </tr>
          ))}
        </Table>
      )}
    </div>
  )
}

type Company = Companies["companies"][number]

function CompaniesTab({ slug }: { slug: string }) {
  const client = useQueryClient()
  const key = ["org", slug, "placements", "companies"]
  const { data, error } = useQuery({
    queryKey: key,
    queryFn: () => api<Companies>(`/orgs/${slug}/placements/companies`),
  })
  const [editing, setEditing] = useState<Company | "new" | null>(null)
  const remove = useMutation({
    mutationFn: (id: string) =>
      api(`/orgs/${slug}/placements/companies/${id}`, { method: "DELETE" }),
    onSuccess: () => client.invalidateQueries({ queryKey: key }),
    meta: { success: "Company deleted." },
  })
  if (!data) return <Loading error={error} />
  return (
    <div className="grid gap-3">
      {data.can.drives && (
        <div>
          <Button onClick={() => setEditing("new")}>Add company</Button>
        </div>
      )}
      {data.companies.length === 0 ? (
        <p className="text-body-sm text-body">No companies yet.</p>
      ) : (
        <Table headers={["Company", "Sector", "Drives", ""]}>
          {data.companies.map((c) => (
            <tr key={c.id} data-testid="placement-company">
              <td>
                <span className="text-ink">{c.name}</span>
                {c.website && (
                  <span className="block text-caption break-all">
                    {c.website}
                  </span>
                )}
              </td>
              <td>{c.sector || "—"}</td>
              <td className="tabular-nums">{c.drives}</td>
              <td className="text-right whitespace-nowrap">
                {data.can.drives && (
                  <>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setEditing(c)}
                    >
                      Edit
                    </Button>
                    {c.drives === 0 && (
                      <ConfirmButton
                        size="sm"
                        variant="ghost"
                        title={`Delete ${c.name}?`}
                        description="It has no drives. This can't be undone."
                        confirmLabel="Delete company"
                        onConfirm={() => remove.mutate(c.id)}
                      >
                        Delete
                      </ConfirmButton>
                    )}
                  </>
                )}
              </td>
            </tr>
          ))}
        </Table>
      )}
      {editing && (
        <CompanyDialog
          slug={slug}
          company={editing === "new" ? null : editing}
          onDone={() => setEditing(null)}
        />
      )}
    </div>
  )
}

function CompanyDialog({
  slug,
  company,
  onDone,
}: {
  slug: string
  company: Company | null
  onDone: () => void
}) {
  const client = useQueryClient()
  const [form, setForm] = useState({
    name: company?.name ?? "",
    website: company?.website ?? "",
    sector: company?.sector ?? "",
    contact: company?.contact ?? "",
    notes: company?.notes ?? "",
  })
  const save = useMutation({
    mutationFn: () =>
      company
        ? api(`/orgs/${slug}/placements/companies/${company.id}`, {
            method: "PUT",
            body: form,
          })
        : api(`/orgs/${slug}/placements/companies`, { body: form }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["org", slug, "placements"] })
      onDone()
    },
    meta: { success: "Company saved.", quiet: true },
  })
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm({ ...form, [k]: e.target.value })
  return (
    <Dialog open onOpenChange={(open) => !open && onDone()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {company ? `Edit ${company.name}` : "Add a company"}
          </DialogTitle>
        </DialogHeader>
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            save.mutate()
          }}
        >
          <Field label="Name">
            <TextInput value={form.name} onChange={set("name")} />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Website (optional)">
              <TextInput
                value={form.website}
                placeholder="https://…"
                onChange={set("website")}
              />
            </Field>
            <Field label="Sector (optional)">
              <TextInput
                value={form.sector}
                placeholder="IT services"
                onChange={set("sector")}
              />
            </Field>
          </div>
          <Field
            label="Recruiter's contact (optional)"
            help="Only the placement office sees it."
          >
            <TextArea rows={2} value={form.contact} onChange={set("contact")} />
          </Field>
          <Field label="Notes (optional)">
            <TextArea rows={2} value={form.notes} onChange={set("notes")} />
          </Field>
          {save.error && (
            <FormMessage message={{ text: save.error.message, kind: "err" }} />
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onDone}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={!form.name.trim() || save.isPending}
            >
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function SettingsTab({ slug }: { slug: string }) {
  const client = useQueryClient()
  const key = ["org", slug, "placements", "settings"]
  const { data, error } = useQuery({
    queryKey: key,
    queryFn: () => api<Settings>(`/orgs/${slug}/placements/settings`),
  })
  if (!data) return <Loading error={error} />
  return (
    <SettingsForm
      slug={slug}
      data={data}
      onSaved={() => client.invalidateQueries({ queryKey: key })}
    />
  )
}

function SettingsForm({
  slug,
  data,
  onSaved,
}: {
  slug: string
  data: Settings
  onSaved: () => void
}) {
  const [mode, setMode] = useState(data.settings.mode)
  const [dream, setDream] = useState(String(data.settings.dreamMultiple))
  const save = useMutation({
    mutationFn: () =>
      api(`/orgs/${slug}/placements/settings`, {
        method: "PUT",
        body: { mode, dreamMultiple: Number(dream) },
      }),
    onSuccess: onSaved,
    meta: { success: "Offer policy saved." },
  })
  return (
    <Card>
      <form
        className="grid max-w-xl gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          save.mutate()
        }}
      >
        <div>
          <h2 className="text-title-sm text-ink">Offer policy</h2>
          <p className="text-body-sm text-body">
            Whether a student who has an offer may apply to more drives.
          </p>
        </div>
        <RadioGroup
          value={mode}
          onValueChange={(v) => setMode(v as typeof mode)}
          className="gap-2"
          disabled={!data.can.drives}
        >
          <label className="flex items-start gap-2 text-body-sm">
            <RadioGroupItem
              value="one"
              aria-label="One offer, then dream drives"
            />
            <span>
              <span className="text-ink">One offer, then dream drives</span>
              <span className="block text-caption">
                Once placed, only drives paying the multiple below of their best
                offer or more.
              </span>
            </span>
          </label>
          <label className="flex items-start gap-2 text-body-sm">
            <RadioGroupItem value="unlimited" aria-label="Unlimited" />
            <span>
              <span className="text-ink">Unlimited</span>
              <span className="block text-caption">
                Placed students may apply to any drive they're eligible for.
              </span>
            </span>
          </label>
        </RadioGroup>
        {mode === "one" && (
          <div className="max-w-xs">
            <Field
              label="A dream drive pays at least"
              help="Times the student's best offer, like 1.5."
            >
              <TextInput
                type="number"
                min={1}
                max={10}
                step="0.1"
                value={dream}
                disabled={!data.can.drives}
                onChange={(e) => setDream(e.target.value)}
              />
            </Field>
          </div>
        )}
        {data.can.drives && (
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
