"use client"

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  PUBLICATION_KINDS,
  RESEARCH_INDEX_LABEL,
  RESEARCH_INDEXES,
  RESEARCH_KIND_LABEL,
  RESEARCH_KINDS,
  type ResearchKind,
} from "@workspace/judge"
import { useState } from "react"

import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"

import { ConfirmButton } from "@/components/confirm"
import { EditorSheet } from "@/components/editor-sheet"
import {
  Check,
  Field,
  SelectInput,
  TextArea,
  TextInput,
} from "@/components/form"
import { Card, Loading, PageTitle } from "@/features/admin/components/shell"
import type { myResearch } from "@/features/research/server"
import { AGENCY_TYPE_LABEL, STATUS_LABEL } from "@/features/research/schemas"
import { api } from "@/lib/api/client"
import type { ApiResult } from "@/lib/api/types"

type Data = ApiResult<typeof myResearch>
export type Record = Data["records"][number]
/** What the editor needs of a record (the research cell's list has no `mine`). */
export type Editable = Omit<Record, "mine">

/** Manage › My research: a teacher's own records, adding and fixing them. */
export function MyResearch({ slug }: { slug: string }) {
  const key = ["org", slug, "research", "mine"]
  const { data, error } = useQuery({
    queryKey: key,
    queryFn: () => api<Data>(`/orgs/${slug}/research/mine`),
  })
  const [editing, setEditing] = useState<Record | "new" | null>(null)
  if (!data) return <Loading error={error} />
  const returned = data.records.filter((r) => r.status === "returned")
  return (
    <div className="grid min-w-0 gap-4 *:min-w-0">
      <PageTitle>My research</PageTitle>
      <p className="max-w-2xl text-body-sm text-body">
        Your publications, patents, funded projects, consultancy and PhD
        scholars. The research cell verifies each one; verified records count in
        the college&apos;s NIRF and NAAC figures. A record you share with
        colleagues is added once, by one of you, with the others as co-authors.
      </p>
      <div>
        <Button onClick={() => setEditing("new")}>Add a record</Button>
      </div>
      {returned.length > 0 && (
        <p className="rounded-md border border-border bg-muted px-3 py-2 text-body-sm text-body">
          {returned.length === 1
            ? "One record was"
            : `${returned.length} records were`}{" "}
          returned by the research cell. Fix and save to send it back.
        </p>
      )}
      {data.records.length === 0 ? (
        <p className="text-body-sm text-body">No records yet.</p>
      ) : (
        <div className="grid gap-3">
          {data.records.map((r) => (
            <RecordCard
              key={r.id}
              slug={slug}
              me={data.me}
              record={r}
              onEdit={() => setEditing(r)}
            />
          ))}
        </div>
      )}
      {editing && (
        <RecordSheet
          slug={slug}
          me={data.me}
          record={editing === "new" ? null : editing}
          onDone={() => setEditing(null)}
        />
      )}
    </div>
  )
}

function RecordCard({
  slug,
  me,
  record: r,
  onEdit,
}: {
  slug: string
  /** The person reading, so "With" lists only the others. */
  me: string
  record: Record
  onEdit: () => void
}) {
  const client = useQueryClient()
  const remove = useMutation({
    mutationFn: () =>
      api(`/orgs/${slug}/research/records/${r.id}`, { method: "DELETE" }),
    onSuccess: () =>
      client.invalidateQueries({ queryKey: ["org", slug, "research"] }),
    meta: { success: "Record deleted." },
  })
  return (
    <Card>
      <article className="grid gap-2" data-testid="research-record">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-caption">
              {r.kindLabel}
              {r.year ? ` · ${r.year}` : ""}
              {r.venue ? ` · ${r.venue}` : ""}
            </p>
            <h3 className="font-medium text-body text-ink">{r.title}</h3>
            {r.people.some((p) => p.id !== me) && (
              <p className="text-caption">
                With{" "}
                {r.people
                  .filter((p) => p.id !== me)
                  .map((p) => p.name)
                  .join(", ")}
              </p>
            )}
          </div>
          <Badge variant={r.status === "verified" ? "secondary" : "outline"}>
            {STATUS_LABEL[r.status]}
          </Badge>
        </div>
        {r.status === "returned" && r.note && (
          <p className="text-body-sm text-destructive">
            Research cell: {r.note}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={onEdit}>
            {r.status === "returned" ? "Fix" : "Edit"}
          </Button>
          {r.status !== "verified" && (
            <ConfirmButton
              size="sm"
              variant="ghost"
              title="Delete this record?"
              description="It's removed for everyone on it. This can't be undone."
              confirmLabel="Delete record"
              onConfirm={() => remove.mutate()}
            >
              Delete
            </ConfirmButton>
          )}
        </div>
      </article>
    </Card>
  )
}

type Form = {
  kind: ResearchKind
  title: string
  year: string
  doi: string
  venue: string
  issn: string
  isbn: string
  indexed: string[]
  authors: string
  evidence: string
  coAuthors: { id: string; name: string }[]
  details: { [key: string]: string }
  received: { year: string; amount: string }[]
}

const blank: Form = {
  kind: "journal",
  title: "",
  year: "",
  doi: "",
  venue: "",
  issn: "",
  isbn: "",
  indexed: [],
  authors: "",
  evidence: "",
  coAuthors: [],
  details: {},
  received: [],
}

function formOf(r: Editable | null, me: string | null): Form {
  if (!r) return blank
  const d = r.details as { [key: string]: unknown }
  const received = (d.received ?? {}) as { [year: string]: number }
  return {
    kind: r.kind,
    title: r.title,
    year: r.year ? String(r.year) : "",
    doi: r.doi ?? "",
    venue: r.venue,
    issn: r.issn,
    isbn: r.isbn,
    indexed: r.indexed,
    authors: r.authors.join("\n"),
    evidence: r.evidence,
    coAuthors: r.people.filter((p) => p.id !== me),
    details: Object.fromEntries(
      Object.entries(d)
        .filter(([k]) => k !== "received")
        .map(([k, v]) => [k, String(v ?? "")])
    ),
    received: Object.entries(received).map(([year, amount]) => ({
      year,
      amount: String(amount),
    })),
  }
}

function bodyOf(f: Form) {
  const isPub = (PUBLICATION_KINDS as readonly string[]).includes(f.kind)
  const received = Object.fromEntries(
    f.received
      .filter((r) => r.year.trim() && r.amount.trim())
      .map((r) => [r.year.trim(), Number(r.amount)])
  )
  const d = f.details
  const details =
    f.kind === "patent"
      ? {
          number: d.number ?? "",
          status: d.status || "filed",
          filedOn: d.filedOn ?? "",
          publishedOn: d.publishedOn ?? "",
          grantedOn: d.grantedOn ?? "",
        }
      : f.kind === "project"
        ? {
            agency: d.agency ?? "",
            agencyType: d.agencyType || "government",
            role: d.role || "pi",
            sanctioned: Number(d.sanctioned || 0),
            startsOn: d.startsOn ?? "",
            endsOn: d.endsOn ?? "",
            received,
          }
        : f.kind === "consultancy"
          ? { client: d.client ?? "", received }
          : f.kind === "phd"
            ? {
                scholar: d.scholar ?? "",
                status: d.status || "registered",
                registeredOn: d.registeredOn ?? "",
                awardedOn: d.awardedOn ?? "",
              }
            : {}
  return {
    kind: f.kind,
    title: f.title,
    year: f.year ? Number(f.year) : null,
    evidence: f.evidence,
    coAuthors: f.coAuthors.map((p) => p.id),
    details,
    ...(isPub
      ? {
          doi: f.doi,
          venue: f.venue,
          issn: f.issn,
          isbn: f.isbn,
          indexed: f.indexed,
          authors: f.authors
            .split("\n")
            .map((a) => a.trim())
            .filter(Boolean),
        }
      : {}),
  }
}

export function RecordSheet({
  slug,
  me,
  record,
  onDone,
}: {
  slug: string
  /** The person reading, left out of "colleagues on it". */
  me: string
  record: Editable | null
  onDone: () => void
}) {
  const client = useQueryClient()

  const [f, setF] = useState<Form>(() => formOf(record, me))
  const [lookupNote, setLookupNote] = useState<string | null>(null)
  const isPub = (PUBLICATION_KINDS as readonly string[]).includes(f.kind)
  const set = (k: keyof Form) => (e: { target: { value: string } }) =>
    setF({ ...f, [k]: e.target.value })
  const setD = (k: string) => (e: { target: { value: string } }) =>
    setF({ ...f, details: { ...f.details, [k]: e.target.value } })
  const save = useMutation({
    mutationFn: () =>
      record
        ? api(`/orgs/${slug}/research/records/${record.id}`, {
            method: "PUT",
            body: bodyOf(f),
          })
        : api(`/orgs/${slug}/research/mine`, { body: bodyOf(f) }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["org", slug, "research"] })
      onDone()
    },
    meta: { success: "Record saved.", quiet: true },
  })
  const lookup = useMutation({
    mutationFn: () =>
      api<{
        result: "found" | "missing" | "unavailable"
        existing: { id: string; title: string } | null
        work?: {
          title: string
          year: number | null
          kind: ResearchKind
          venue: string
          issn: string
          isbn: string
          authors: string[]
        }
      }>(`/orgs/${slug}/research/lookup?doi=${encodeURIComponent(f.doi)}`),
    onSuccess: (r) => {
      if (r.existing && r.existing.id !== record?.id) {
        setLookupNote(
          `This DOI is already recorded here ("${r.existing.title}"). Ask its author to add you as a co-author.`
        )
        return
      }
      if (r.result === "found" && r.work) {
        setF({
          ...f,
          kind: r.work.kind,
          title: r.work.title,
          year: r.work.year ? String(r.work.year) : f.year,
          venue: r.work.venue,
          issn: r.work.issn,
          isbn: r.work.isbn,
          authors: r.work.authors.join("\n"),
        })
        setLookupNote("Filled in from the DOI. Check it, then save.")
      } else
        setLookupNote(
          r.result === "missing"
            ? "No publication with this DOI was found; fill it in by hand."
            : "The DOI services didn't answer; fill it in by hand."
        )
    },
    meta: { quiet: true },
  })
  return (
    <EditorSheet
      title={record ? "Edit the record" : "Add a research record"}
      onSubmit={() => save.mutate()}
      onClose={onDone}
      submitLabel="Save"
      submitDisabled={save.isPending}
      error={save.error?.message ?? null}
      testId="research-sheet"
    >
      <div className="grid gap-3">
        {!record && (
          <Field label="Kind">
            <SelectInput
              value={f.kind}
              onChange={(e) =>
                setF({
                  ...f,
                  kind: e.target.value as ResearchKind,
                  details: {},
                })
              }
            >
              {RESEARCH_KINDS.map((k) => (
                <option key={k} value={k}>
                  {RESEARCH_KIND_LABEL[k]}
                </option>
              ))}
            </SelectInput>
          </Field>
        )}
        {isPub && (
          <div className="grid gap-2">
            <div className="flex items-end gap-2">
              <div className="min-w-0 flex-1">
                <Field
                  label="DOI (optional)"
                  help="Like 10.1145/3368089.3409758"
                >
                  <TextInput value={f.doi} onChange={set("doi")} />
                </Field>
              </div>
              <Button
                type="button"
                variant="outline"
                className="mb-5"
                disabled={!f.doi.trim() || lookup.isPending}
                onClick={() => lookup.mutate()}
              >
                Look it up
              </Button>
            </div>
            {(lookupNote || lookup.error) && (
              <p className="text-caption" data-testid="doi-note">
                {lookupNote ?? lookup.error?.message}
              </p>
            )}
          </div>
        )}
        <Field label="Title">
          <TextArea rows={2} value={f.title} onChange={set("title")} />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Year">
            <TextInput type="number" value={f.year} onChange={set("year")} />
          </Field>
          {isPub && (
            <Field
              label={
                f.kind === "book" ? "Publisher" : "Journal, conference or book"
              }
            >
              <TextInput value={f.venue} onChange={set("venue")} />
            </Field>
          )}
        </div>
        {isPub && (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="ISSN (optional)">
                <TextInput value={f.issn} onChange={set("issn")} />
              </Field>
              <Field label="ISBN (optional)">
                <TextInput value={f.isbn} onChange={set("isbn")} />
              </Field>
            </div>
            <fieldset className="grid gap-1">
              <legend className="text-body-sm text-ink">Indexed in</legend>
              <div className="flex flex-wrap gap-4">
                {RESEARCH_INDEXES.map((i) => (
                  <Check
                    key={i}
                    label={RESEARCH_INDEX_LABEL[i]}
                    checked={f.indexed.includes(i)}
                    onCheckedChange={(v) =>
                      setF({
                        ...f,
                        indexed: v
                          ? [...f.indexed, i]
                          : f.indexed.filter((x) => x !== i),
                      })
                    }
                  />
                ))}
              </div>
            </fieldset>
            <Field label="Authors as published" help="One a line, in order.">
              <TextArea rows={3} value={f.authors} onChange={set("authors")} />
            </Field>
          </>
        )}
        {f.kind === "patent" && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Patent or application number">
              <TextInput
                value={f.details.number ?? ""}
                onChange={setD("number")}
              />
            </Field>
            <Field label="Status">
              <SelectInput
                value={f.details.status || "filed"}
                onChange={setD("status")}
              >
                <option value="filed">Filed</option>
                <option value="published">Published</option>
                <option value="granted">Granted</option>
              </SelectInput>
            </Field>
            <Field label="Filed on">
              <TextInput
                type="date"
                value={f.details.filedOn ?? ""}
                onChange={setD("filedOn")}
              />
            </Field>
            <Field label="Published on">
              <TextInput
                type="date"
                value={f.details.publishedOn ?? ""}
                onChange={setD("publishedOn")}
              />
            </Field>
            <Field label="Granted on">
              <TextInput
                type="date"
                value={f.details.grantedOn ?? ""}
                onChange={setD("grantedOn")}
              />
            </Field>
          </div>
        )}
        {f.kind === "project" && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Funding agency">
              <TextInput
                value={f.details.agency ?? ""}
                onChange={setD("agency")}
              />
            </Field>
            <Field label="Agency type">
              <SelectInput
                value={f.details.agencyType || "government"}
                onChange={setD("agencyType")}
              >
                {Object.entries(AGENCY_TYPE_LABEL).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </SelectInput>
            </Field>
            <Field label="Your role">
              <SelectInput
                value={f.details.role || "pi"}
                onChange={setD("role")}
              >
                <option value="pi">Principal investigator</option>
                <option value="co_pi">Co-investigator</option>
              </SelectInput>
            </Field>
            <Field label="Sanctioned (₹)">
              <TextInput
                type="number"
                min={0}
                value={f.details.sanctioned ?? ""}
                onChange={setD("sanctioned")}
              />
            </Field>
            <Field label="Starts">
              <TextInput
                type="date"
                value={f.details.startsOn ?? ""}
                onChange={setD("startsOn")}
              />
            </Field>
            <Field label="Ends">
              <TextInput
                type="date"
                value={f.details.endsOn ?? ""}
                onChange={setD("endsOn")}
              />
            </Field>
          </div>
        )}
        {f.kind === "consultancy" && (
          <Field label="Client">
            <TextInput
              value={f.details.client ?? ""}
              onChange={setD("client")}
            />
          </Field>
        )}
        {(f.kind === "project" || f.kind === "consultancy") && (
          <Received f={f} setF={setF} />
        )}
        {f.kind === "phd" && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Scholar">
              <TextInput
                value={f.details.scholar ?? ""}
                onChange={setD("scholar")}
              />
            </Field>
            <Field label="Status">
              <SelectInput
                value={f.details.status || "registered"}
                onChange={setD("status")}
              >
                <option value="registered">Registered</option>
                <option value="awarded">Awarded</option>
              </SelectInput>
            </Field>
            <Field label="Registered on">
              <TextInput
                type="date"
                value={f.details.registeredOn ?? ""}
                onChange={setD("registeredOn")}
              />
            </Field>
            <Field label="Awarded on">
              <TextInput
                type="date"
                value={f.details.awardedOn ?? ""}
                onChange={setD("awardedOn")}
              />
            </Field>
          </div>
        )}
        <CoAuthors slug={slug} f={f} setF={setF} />
        <Field
          label="Evidence (optional)"
          help="A link the research cell can check: the DOI page, a publisher's page, a sanction letter in a drive."
        >
          <TextInput
            value={f.evidence}
            placeholder="https://…"
            onChange={set("evidence")}
          />
        </Field>
      </div>
    </EditorSheet>
  )
}

function Received({ f, setF }: { f: Form; setF: (f: Form) => void }) {
  return (
    <fieldset className="grid gap-2">
      <legend className="text-body-sm text-ink">
        Money received, by financial year
      </legend>
      {f.received.map((r, i) => (
        <div key={i} className="flex flex-wrap items-end gap-2">
          <TextInput
            aria-label="Financial year"
            className="w-28"
            placeholder="2024-25"
            value={r.year}
            onChange={(e) =>
              setF({
                ...f,
                received: f.received.map((x, j) =>
                  j === i ? { ...x, year: e.target.value } : x
                ),
              })
            }
          />
          <TextInput
            aria-label="Amount received (₹)"
            className="w-40"
            type="number"
            min={0}
            placeholder="₹"
            value={r.amount}
            onChange={(e) =>
              setF({
                ...f,
                received: f.received.map((x, j) =>
                  j === i ? { ...x, amount: e.target.value } : x
                ),
              })
            }
          />
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() =>
              setF({ ...f, received: f.received.filter((_, j) => j !== i) })
            }
          >
            Remove
          </Button>
        </div>
      ))}
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="justify-self-start"
        onClick={() =>
          setF({ ...f, received: [...f.received, { year: "", amount: "" }] })
        }
      >
        Add a year
      </Button>
    </fieldset>
  )
}

function CoAuthors({
  slug,
  f,
  setF,
}: {
  slug: string
  f: Form
  setF: (f: Form) => void
}) {
  const [q, setQ] = useState("")
  const { data } = useQuery({
    queryKey: ["org", slug, "research", "people", q],
    queryFn: () =>
      api<{ id: string; name: string | null; email: string }[]>(
        `/orgs/${slug}/research/people?q=${encodeURIComponent(q)}`
      ),
    enabled: q.trim().length >= 2,
  })
  return (
    <div className="grid gap-2">
      <Field
        label="Colleagues on it (optional)"
        help="Teachers here who are co-authors, co-inventors or co-investigators; it shows in their records too."
      >
        <TextInput
          value={q}
          placeholder="Search by name"
          onChange={(e) => setQ(e.target.value)}
        />
      </Field>
      {q.trim().length >= 2 && data && (
        <div className="flex flex-wrap gap-2">
          {data
            .filter((p) => !f.coAuthors.some((c) => c.id === p.id))
            .map((p) => (
              <Button
                key={p.id}
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  setF({
                    ...f,
                    coAuthors: [
                      ...f.coAuthors,
                      { id: p.id, name: p.name ?? p.email },
                    ],
                  })
                  setQ("")
                }}
              >
                Add {p.name ?? p.email}
              </Button>
            ))}
        </div>
      )}
      {f.coAuthors.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {f.coAuthors.map((c) => (
            <Badge key={c.id} variant="secondary" className="gap-1">
              {c.name}
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                aria-label={`Remove ${c.name}`}
                onClick={() =>
                  setF({
                    ...f,
                    coAuthors: f.coAuthors.filter((x) => x.id !== c.id),
                  })
                }
              >
                ×
              </Button>
            </Badge>
          ))}
        </div>
      )}
    </div>
  )
}
