"use client"

import { XIcon } from "@phosphor-icons/react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useRouter } from "next/navigation"
import { useState, type ReactNode } from "react"

import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@workspace/ui/components/tabs"

import { ConfirmButton } from "@/components/confirm"
import {
  Field,
  FormMessage,
  SelectInput,
  TextArea,
  TextInput,
} from "@/components/form"
import { Card, Loading, PageTitle } from "@/features/admin/components/shell"
import { GroupChecklist } from "@/features/orgs/components/group-checklist"
import type { getDrive } from "@/features/placements/server"
import { api } from "@/lib/api/client"
import type { ApiResult } from "@/lib/api/types"
import { orgPages } from "@/lib/paths"

import { Applicants } from "./applicants"
import { STATUS } from "./office"

type Data = ApiResult<typeof getDrive>
type Round = {
  id?: string
  name: string
  kind: "contest" | "recorded"
  minScore: string
  top: string
}

/** "2026-12-05T10:00" in the browser's time, for a datetime-local input. */
const local = (iso: string | null | undefined) => {
  if (!iso) return ""
  const d = new Date(iso)
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 16)
}
const iso = (value: string) => (value ? new Date(value).toISOString() : "")
const num = (v: string) => (v.trim() === "" ? null : Number(v))

/** Manage › Placements › a drive: who may apply, what it pays, its rounds, and its status. */
export function DriveEditor({ slug, id }: { slug: string; id: string }) {
  const { data, error } = useQuery({
    queryKey: ["org", slug, "placements", "drive", id],
    queryFn: () => api<Data>(`/orgs/${slug}/placements/drives/${id}`),
  })
  if (!data) return <Loading error={error} />
  return <Form slug={slug} id={id} data={data} />
}

function Form({ slug, id, data }: { slug: string; id: string; data: Data }) {
  const client = useQueryClient()
  const router = useRouter()
  const d = data.drive
  const [form, setForm] = useState({
    companyId: d?.companyId ?? data.companies[0]?.id ?? "",
    title: d?.title ?? "",
    role: d?.role ?? "",
    kind: (d?.kind ?? "full_time") as "full_time" | "internship",
    ctc: d ? String(d.ctc) : "",
    stipend: d?.stipend != null ? String(d.stipend) : "",
    location: d?.location ?? "",
    description: d?.description ?? "",
    opensAt: local(d?.opensAt),
    closesAt: local(d?.closesAt),
    passingYear: d?.passingYear != null ? String(d.passingYear) : "",
    minCgpa: d?.minCgpa != null ? String(d.minCgpa) : "",
    maxBacklogs: d?.maxBacklogs != null ? String(d.maxBacklogs) : "",
  })
  const [audience, setAudience] = useState<string[]>(d?.audience ?? [])
  const [rounds, setRounds] = useState<Round[]>(
    (d?.rounds ?? []).map((r) => ({
      id: r.id,
      name: r.name,
      kind: r.kind,
      minScore: r.minScore != null ? String(r.minScore) : "",
      top: r.top != null ? String(r.top) : "",
    }))
  )
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm({ ...form, [k]: e.target.value })
  const refresh = () =>
    client.invalidateQueries({ queryKey: ["org", slug, "placements"] })
  const save = useMutation({
    mutationFn: () =>
      api<{ id: string }>(
        id === "new"
          ? `/orgs/${slug}/placements/drives`
          : `/orgs/${slug}/placements/drives/${id}`,
        {
          method: id === "new" ? "POST" : "PUT",
          body: {
            companyId: form.companyId,
            title: form.title,
            role: form.role,
            kind: form.kind,
            ctc: Number(form.ctc || 0),
            stipend: form.kind === "internship" ? num(form.stipend) : null,
            location: form.location,
            description: form.description,
            opensAt: iso(form.opensAt),
            closesAt: iso(form.closesAt),
            audience,
            passingYear: num(form.passingYear),
            minCgpa: num(form.minCgpa),
            maxBacklogs: num(form.maxBacklogs),
            rounds: rounds.map((r) => ({
              ...(r.id ? { id: r.id } : {}),
              name: r.name,
              kind: r.kind,
              minScore: r.kind === "contest" ? num(r.minScore) : null,
              top: r.kind === "contest" ? num(r.top) : null,
            })),
            ...(d ? { expectedUpdatedAt: d.updatedAt } : {}),
          },
        }
      ),
    onSuccess: (saved) => {
      void refresh()
      if (id === "new")
        router.replace(orgPages(slug).manage(`/placements/drives/${saved.id}`))
    },
    meta: { success: "Drive saved.", quiet: true },
  })
  const status = useMutation({
    mutationFn: (next: string) =>
      api(`/orgs/${slug}/placements/drives/${id}/status`, {
        body: { status: next },
      }),
    onSuccess: refresh,
    meta: { success: "Done." },
  })
  const remove = useMutation({
    mutationFn: () =>
      api(`/orgs/${slug}/placements/drives/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      void refresh()
      router.replace(orgPages(slug).manage("/placements"))
    },
    meta: { success: "Drive deleted." },
  })
  const editable = data.can.drives && d?.status !== "completed"
  if (data.companies.length === 0)
    return (
      <div className="grid gap-4">
        <PageTitle>New drive</PageTitle>
        <p className="text-body-sm text-body">
          Add the company first, under Placements › Companies.
        </p>
      </div>
    )
  return (
    <div className="grid min-w-0 gap-4 *:min-w-0">
      <PageTitle>{d ? d.title : "New drive"}</PageTitle>
      {d && (
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={d.status === "open" ? "secondary" : "outline"}>
            {STATUS[d.status]}
          </Badge>
          {data.can.drives && d.status === "draft" && (
            <Button size="sm" onClick={() => status.mutate("open")}>
              Open applications
            </Button>
          )}
          {data.can.drives && d.status === "open" && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => status.mutate("closed")}
            >
              Close applications
            </Button>
          )}
          {data.can.drives && d.status === "closed" && (
            <>
              <Button
                size="sm"
                variant="outline"
                onClick={() => status.mutate("open")}
              >
                Reopen
              </Button>
              <ConfirmButton
                size="sm"
                variant="outline"
                title="Mark the drive completed?"
                description="It can't be changed or reopened afterwards."
                confirmLabel="Complete drive"
                onConfirm={() => status.mutate("completed")}
              >
                Complete
              </ConfirmButton>
            </>
          )}
          {data.can.drives && d.status !== "completed" && (
            <ConfirmButton
              size="sm"
              variant="ghost"
              title="Delete this drive?"
              description="Only a drive nobody applied to can be deleted."
              confirmLabel="Delete drive"
              onConfirm={() => remove.mutate()}
            >
              Delete
            </ConfirmButton>
          )}
        </div>
      )}
      <DriveTabs slug={slug} driveId={d?.id ?? null}>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            save.mutate()
          }}
        >
          <Card>
            <div className="grid gap-3 md:grid-cols-2">
              <Field label="Company">
                <SelectInput
                  value={form.companyId}
                  disabled={!editable}
                  onChange={set("companyId")}
                >
                  {data.companies.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </SelectInput>
              </Field>
              <Field label="Title">
                <TextInput
                  value={form.title}
                  disabled={!editable}
                  placeholder="Campus hiring 2027"
                  onChange={set("title")}
                />
              </Field>
              <Field label="Role (optional)">
                <TextInput
                  value={form.role}
                  disabled={!editable}
                  placeholder="Software engineer"
                  onChange={set("role")}
                />
              </Field>
              <Field label="Kind">
                <SelectInput
                  value={form.kind}
                  disabled={!editable}
                  onChange={set("kind")}
                >
                  <option value="full_time">Full time</option>
                  <option value="internship">Internship</option>
                </SelectInput>
              </Field>
              {form.kind === "full_time" ? (
                <Field label="Package (lakh a year, CTC)">
                  <TextInput
                    type="number"
                    min={0}
                    step="0.01"
                    value={form.ctc}
                    disabled={!editable}
                    onChange={set("ctc")}
                  />
                </Field>
              ) : (
                <Field label="Stipend (₹ a month, optional)">
                  <TextInput
                    type="number"
                    min={0}
                    value={form.stipend}
                    disabled={!editable}
                    onChange={set("stipend")}
                  />
                </Field>
              )}
              <Field label="Location (optional)">
                <TextInput
                  value={form.location}
                  disabled={!editable}
                  onChange={set("location")}
                />
              </Field>
              <Field label="Applications open">
                <TextInput
                  type="datetime-local"
                  value={form.opensAt}
                  disabled={!editable}
                  onChange={set("opensAt")}
                />
              </Field>
              <Field label="Applications close">
                <TextInput
                  type="datetime-local"
                  value={form.closesAt}
                  disabled={!editable}
                  onChange={set("closesAt")}
                />
              </Field>
            </div>
            <div className="mt-3">
              <Field
                label="About the drive (optional)"
                help="The role, the rounds, what to bring. Markdown."
              >
                <TextArea
                  rows={5}
                  value={form.description}
                  disabled={!editable}
                  onChange={set("description")}
                />
              </Field>
            </div>
          </Card>
          <Card>
            <h2 className="text-title-sm text-ink">Who may apply</h2>
            <p className="mb-3 text-body-sm text-body">
              Leave a bar empty for no bar. No classes ticked means every class.
            </p>
            <div className="grid gap-3 md:grid-cols-3">
              <Field label="Passing-out year">
                <TextInput
                  type="number"
                  min={2000}
                  max={2100}
                  value={form.passingYear}
                  disabled={!editable}
                  onChange={set("passingYear")}
                />
              </Field>
              <Field label="Minimum CGPA">
                <TextInput
                  type="number"
                  min={0}
                  max={10}
                  step="0.1"
                  value={form.minCgpa}
                  disabled={!editable}
                  onChange={set("minCgpa")}
                />
              </Field>
              <Field label="Most backlogs allowed">
                <TextInput
                  type="number"
                  min={0}
                  max={50}
                  value={form.maxBacklogs}
                  disabled={!editable}
                  onChange={set("maxBacklogs")}
                />
              </Field>
            </div>
            <div className="mt-3">
              <GroupChecklist
                groups={data.groups}
                levels={data.levels}
                value={audience}
                onChange={setAudience}
                size="sm"
              />
            </div>
          </Card>
          <Card>
            <h2 className="text-title-sm text-ink">Rounds</h2>
            <p className="mb-3 text-body-sm text-body">
              In order. A coding round is a contest in the coding lab, open only
              to applicants still in; its cut-off moves students on. Other
              rounds are marked here.
            </p>
            <div className="grid gap-2">
              {rounds.map((r, i) => (
                <div
                  key={r.id ?? `new-${i}`}
                  className="grid gap-2 rounded-md border border-hairline p-2 sm:grid-cols-[2fr_1.2fr_1fr_1fr_auto] sm:items-end"
                  data-testid="drive-round"
                >
                  <Field label={`Round ${i + 1}`}>
                    <TextInput
                      value={r.name}
                      disabled={!editable}
                      placeholder="Online coding test"
                      onChange={(e) =>
                        setRounds(
                          rounds.map((x, j) =>
                            j === i ? { ...x, name: e.target.value } : x
                          )
                        )
                      }
                    />
                  </Field>
                  <Field label="Kind">
                    <SelectInput
                      value={r.kind}
                      disabled={!editable}
                      onChange={(e) =>
                        setRounds(
                          rounds.map((x, j) =>
                            j === i
                              ? { ...x, kind: e.target.value as Round["kind"] }
                              : x
                          )
                        )
                      }
                    >
                      <option value="contest">Coding contest</option>
                      <option value="recorded">Marked here</option>
                    </SelectInput>
                  </Field>
                  {r.kind === "contest" ? (
                    <>
                      <Field label="Cut-off score">
                        <TextInput
                          type="number"
                          min={0}
                          value={r.minScore}
                          disabled={!editable}
                          onChange={(e) =>
                            setRounds(
                              rounds.map((x, j) =>
                                j === i ? { ...x, minScore: e.target.value } : x
                              )
                            )
                          }
                        />
                      </Field>
                      <Field label="Or the top">
                        <TextInput
                          type="number"
                          min={1}
                          value={r.top}
                          disabled={!editable}
                          onChange={(e) =>
                            setRounds(
                              rounds.map((x, j) =>
                                j === i ? { ...x, top: e.target.value } : x
                              )
                            )
                          }
                        />
                      </Field>
                    </>
                  ) : (
                    <span className="text-caption sm:col-span-2">
                      Each applicant is marked cleared or not.
                    </span>
                  )}
                  {editable && (
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="ghost"
                      aria-label={`Remove round ${i + 1}`}
                      onClick={() =>
                        setRounds(rounds.filter((_, j) => j !== i))
                      }
                    >
                      <XIcon />
                    </Button>
                  )}
                </div>
              ))}
              {editable && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="justify-self-start"
                  onClick={() =>
                    setRounds([
                      ...rounds,
                      {
                        name: "",
                        kind: rounds.length === 0 ? "contest" : "recorded",
                        minScore: "",
                        top: "",
                      },
                    ])
                  }
                >
                  Add a round
                </Button>
              )}
            </div>
          </Card>
          {save.error && (
            <FormMessage message={{ text: save.error.message, kind: "err" }} />
          )}
          {editable && (
            <div>
              <Button
                type="submit"
                disabled={
                  save.isPending ||
                  !form.title.trim() ||
                  !form.opensAt ||
                  !form.closesAt
                }
              >
                {d ? "Save" : "Add the drive"}
              </Button>
            </div>
          )}
        </form>
      </DriveTabs>
    </div>
  )
}

/** A saved drive's page: its applicants first, then its details. */
function DriveTabs({
  slug,
  driveId,
  children,
}: {
  slug: string
  driveId: string | null
  children: ReactNode
}) {
  if (!driveId) return children
  return (
    <Tabs defaultValue="applicants" className="min-w-0">
      <TabsList>
        <TabsTrigger value="applicants">Applicants</TabsTrigger>
        <TabsTrigger value="details">Details</TabsTrigger>
      </TabsList>
      <TabsContent value="applicants" className="min-w-0 pt-4">
        <Applicants slug={slug} driveId={driveId} />
      </TabsContent>
      <TabsContent value="details" className="min-w-0 pt-4">
        {children}
      </TabsContent>
    </Tabs>
  )
}
