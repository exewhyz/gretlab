"use client"

import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query"
import {
  RESEARCH_INDEX_LABEL,
  RESEARCH_KIND_LABEL,
  RESEARCH_KINDS,
} from "@workspace/judge"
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

import { Figure, Figures } from "@/components/figures"
import { JobProgress } from "@/components/job-progress"
import {
  Field,
  FormMessage,
  SelectInput,
  TextArea,
  TextInput,
} from "@/components/form"
import {
  Card,
  Loading,
  PageTitle,
  Pager,
} from "@/features/admin/components/shell"
import type { listResearch } from "@/features/research/review"
import { STATUS_LABEL } from "@/features/research/schemas"
import { api } from "@/lib/api/client"
import type { ApiResult } from "@/lib/api/types"
import { useDebounced } from "@/lib/use-debounced"

import { RecordSheet } from "./my-research"

type Data = ApiResult<typeof listResearch>
type Item = Data["items"][number]

/** Manage › Research: the research cell's queue and every record. */
export function ResearchCell({ slug }: { slug: string }) {
  const [status, setStatus] = useState("")
  const [kind, setKind] = useState("")
  const [year, setYear] = useState("")
  const [q, setQ] = useState("")
  const [page, setPage] = useState(1)
  const search = useDebounced(q)
  const params = new URLSearchParams({ page: String(page) })
  if (status) params.set("status", status)
  if (kind) params.set("kind", kind)
  if (/^\d{4}$/.test(year)) params.set("year", year)
  if (search) params.set("q", search)
  const { data, error, isPlaceholderData } = useQuery({
    queryKey: [
      "org",
      slug,
      "research",
      "all",
      status,
      kind,
      year,
      search,
      page,
    ],
    queryFn: () => api<Data>(`/orgs/${slug}/research?${params.toString()}`),
    placeholderData: keepPreviousData,
  })
  const [returning, setReturning] = useState<Item | null>(null)
  const [editing, setEditing] = useState<Item | null>(null)
  if (!data) return <Loading error={error} />
  const csv = new URLSearchParams(params)
  csv.delete("page")
  csv.set("format", "csv")
  return (
    <div className="grid min-w-0 gap-4 *:min-w-0">
      <PageTitle>Research</PageTitle>
      {data.can.verify && <RefreshCitations slug={slug} />}
      <Figures>
        <Figure
          label="Waiting to be verified"
          value={String(data.counts.submitted)}
        />
        <Figure label="Verified" value={String(data.counts.verified)} />
        <Figure label="Returned" value={String(data.counts.returned)} />
      </Figures>
      <div className="flex flex-wrap items-end gap-2">
        <SelectInput
          aria-label="Status"
          className="w-full sm:w-52"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value)
            setPage(1)
          }}
        >
          <option value="">Every status</option>
          <option value="submitted">Waiting to be verified</option>
          <option value="verified">Verified</option>
          <option value="returned">Returned</option>
        </SelectInput>
        <SelectInput
          aria-label="Kind"
          className="w-full sm:w-48"
          value={kind}
          onChange={(e) => {
            setKind(e.target.value)
            setPage(1)
          }}
        >
          <option value="">Every kind</option>
          {RESEARCH_KINDS.map((k) => (
            <option key={k} value={k}>
              {RESEARCH_KIND_LABEL[k]}
            </option>
          ))}
        </SelectInput>
        <TextInput
          aria-label="Year"
          className="w-full sm:w-28"
          placeholder="Year"
          inputMode="numeric"
          value={year}
          onChange={(e) => {
            setYear(e.target.value)
            setPage(1)
          }}
        />
        <TextInput
          aria-label="Search records"
          className="w-full sm:w-64"
          placeholder="Title, author or DOI"
          value={q}
          onChange={(e) => {
            setQ(e.target.value)
            setPage(1)
          }}
        />
        <a
          href={`/api/v1/orgs/${slug}/research?${csv.toString()}`}
          download
          className="inline-flex h-9 items-center rounded-md border border-border px-4 text-body-sm font-medium text-ink"
        >
          Download CSV
        </a>
      </div>
      {data.items.length === 0 ? (
        <p className="text-body-sm text-body">No records here.</p>
      ) : (
        <div className={`grid gap-3 ${isPlaceholderData ? "opacity-60" : ""}`}>
          {data.items.map((r) => (
            <ReviewCard
              key={r.id}
              slug={slug}
              item={r}
              canVerify={data.can.verify}
              onReturn={() => setReturning(r)}
              onEdit={() => setEditing(r)}
            />
          ))}
        </div>
      )}
      <Pager
        page={data.page}
        pages={data.pages}
        total={data.total}
        perPage={data.perPage}
        onPage={setPage}
      />
      {returning && (
        <ReturnDialog
          slug={slug}
          item={returning}
          onDone={() => setReturning(null)}
        />
      )}
      {editing && (
        <RecordSheet
          slug={slug}
          me=""
          record={editing}
          onDone={() => setEditing(null)}
        />
      )}
    </div>
  )
}

function ReviewCard({
  slug,
  item: r,
  canVerify,
  onReturn,
  onEdit,
}: {
  slug: string
  item: Item
  canVerify: boolean
  onReturn: () => void
  onEdit: () => void
}) {
  const client = useQueryClient()
  const verify = useMutation({
    mutationFn: () =>
      api(`/orgs/${slug}/research/records/${r.id}/review`, {
        body: { action: "verify" },
      }),
    onSuccess: () =>
      client.invalidateQueries({ queryKey: ["org", slug, "research"] }),
    meta: { success: "Verified." },
  })
  const d = r.details as { [key: string]: unknown }
  const received = Object.entries(
    (d.received ?? {}) as { [year: string]: number }
  )
  return (
    <Card>
      <article className="grid gap-2" data-testid="research-review">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-caption">
              {r.kindLabel}
              {r.year ? ` · ${r.year}` : ""}
              {r.venue ? ` · ${r.venue}` : ""}
            </p>
            <h3 className="font-medium text-body text-ink">{r.title}</h3>
            <p className="text-caption">
              {r.people.map((p) => p.name).join(", ") || "Nobody here"}
              {r.indexed.length > 0 &&
                ` · ${r.indexed
                  .map(
                    (i) =>
                      RESEARCH_INDEX_LABEL[
                        i as keyof typeof RESEARCH_INDEX_LABEL
                      ] ?? i
                  )
                  .join(", ")}`}
              {r.citations !== null && ` · ${r.citations} citations`}
            </p>
            {received.length > 0 && (
              <p className="text-caption">
                Received:{" "}
                {received
                  .map(([y, a]) => `${y} ₹${Number(a).toLocaleString("en-IN")}`)
                  .join(", ")}
              </p>
            )}
            <p className="flex flex-wrap gap-3 text-caption">
              {r.doi && (
                <a
                  className="text-primary underline-offset-2 hover:underline"
                  href={`https://doi.org/${r.doi}`}
                  target="_blank"
                  rel="noreferrer noopener"
                >
                  doi.org/{r.doi}
                </a>
              )}
              {r.evidence && (
                <a
                  className="text-primary underline-offset-2 hover:underline"
                  href={r.evidence}
                  target="_blank"
                  rel="noreferrer noopener"
                >
                  Evidence
                </a>
              )}
            </p>
          </div>
          <Badge variant={r.status === "verified" ? "secondary" : "outline"}>
            {STATUS_LABEL[r.status]}
          </Badge>
        </div>
        {r.status === "returned" && r.note && (
          <p className="text-body-sm text-body">Returned: {r.note}</p>
        )}
        {canVerify && (
          <div className="flex flex-wrap gap-2">
            {r.status !== "verified" && (
              <Button
                size="sm"
                disabled={verify.isPending}
                onClick={() => verify.mutate()}
              >
                Verify
              </Button>
            )}
            {r.status !== "returned" && (
              <Button size="sm" variant="outline" onClick={onReturn}>
                Return
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={onEdit}>
              Edit
            </Button>
          </div>
        )}
      </article>
    </Card>
  )
}

function ReturnDialog({
  slug,
  item,
  onDone,
}: {
  slug: string
  item: Item
  onDone: () => void
}) {
  const client = useQueryClient()
  const [note, setNote] = useState("")
  const send = useMutation({
    mutationFn: () =>
      api(`/orgs/${slug}/research/records/${item.id}/review`, {
        body: { action: "return", note },
      }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["org", slug, "research"] })
      onDone()
    },
    meta: { success: "Returned.", quiet: true },
  })
  return (
    <Dialog open onOpenChange={(open) => !open && onDone()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Return the record</DialogTitle>
        </DialogHeader>
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            send.mutate()
          }}
        >
          <p className="text-body-sm text-body">{item.title}</p>
          <Field
            label="What to fix"
            help="Everyone on the record is told, with this note."
          >
            <TextArea
              rows={3}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </Field>
          {send.error && (
            <FormMessage message={{ text: send.error.message, kind: "err" }} />
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onDone}>
              Cancel
            </Button>
            <Button type="submit" disabled={send.isPending || !note.trim()}>
              Return it
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** Every DOI's citation count read again, in the background. */
function RefreshCitations({ slug }: { slug: string }) {
  const client = useQueryClient()
  const [job, setJob] = useState<string | null>(null)
  const start = useMutation({
    mutationFn: () =>
      api<{ job: string }>(`/orgs/${slug}/research/citations`, {
        method: "POST",
      }),
    onSuccess: (r) => setJob(r.job),
  })
  return job ? (
    <div className="max-w-md">
      <JobProgress
        id={job}
        label="Refreshing citation counts"
        autoDownload={false}
        onFinished={() =>
          client.invalidateQueries({ queryKey: ["org", slug, "research"] })
        }
        onClose={() => setJob(null)}
      />
    </div>
  ) : (
    <div>
      <Button
        variant="outline"
        disabled={start.isPending}
        onClick={() => start.mutate()}
      >
        Refresh citations
      </Button>
      <p className="mt-1 text-caption">
        Read from OpenAlex or Crossref by DOI; also done weekly.
      </p>
    </div>
  )
}
