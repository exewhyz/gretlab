"use client"

import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query"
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
import {
  Field,
  FormMessage,
  SelectInput,
  TextArea,
  TextInput,
} from "@/components/form"
import { Card, Loading, Pager } from "@/features/admin/components/shell"
import type { interestsIn, listPosts } from "@/features/alumni/posts"
import { api } from "@/lib/api/client"
import type { ApiResult } from "@/lib/api/types"
import { formatDate, formatDateTime } from "@/lib/format"

type Posts = ApiResult<typeof listPosts>
type Post = Posts["items"][number]
type Kind = "notice" | "event" | "job"

const KIND_LABEL: Record<Kind, string> = {
  notice: "Notices",
  event: "Events",
  job: "Jobs",
}

/** Alumni posts: notices, events and jobs, with what this person may do on each. */
export function AlumniPosts({ slug }: { slug: string }) {
  const [kind, setKind] = useState<Kind | "">("")
  const [page, setPage] = useState(1)
  const [writing, setWriting] = useState(false)
  const params = new URLSearchParams({ page: String(page) })
  if (kind) params.set("kind", kind)
  const { data, error, isPlaceholderData } = useQuery({
    queryKey: ["org", slug, "alumni", "posts", params.toString()],
    queryFn: () => api<Posts>(`/orgs/${slug}/alumni/posts?${params}`),
    placeholderData: keepPreviousData,
  })
  if (!data) return <Loading error={error} />
  const canWrite = data.can.notices || data.can.jobs
  return (
    <div className="grid min-w-0 gap-3 *:min-w-0">
      <div className="flex flex-wrap items-end gap-2">
        <SelectInput
          className="w-full sm:w-44"
          aria-label="Show"
          value={kind}
          onChange={(e) => {
            setKind(e.target.value as Kind | "")
            setPage(1)
          }}
        >
          <option value="">Everything</option>
          {(Object.keys(KIND_LABEL) as Kind[]).map((k) => (
            <option key={k} value={k}>
              {KIND_LABEL[k]}
            </option>
          ))}
        </SelectInput>
        {canWrite && (
          <Button
            size="sm"
            className="sm:ml-auto"
            onClick={() => setWriting(true)}
          >
            {data.can.notices ? "New post" : "Post a job"}
          </Button>
        )}
      </div>
      {data.items.length === 0 ? (
        <p className="text-body-sm text-body">
          {kind ? "Nothing of this kind yet." : "Nothing posted yet."}
        </p>
      ) : (
        <div className={`grid gap-3 ${isPlaceholderData ? "opacity-60" : ""}`}>
          {data.items.map((p) => (
            <PostCard key={p.id} slug={slug} post={p} can={data.can} />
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
      {writing && (
        <PostDialog
          slug={slug}
          kinds={[
            ...(data.can.notices ? (["notice", "event"] as const) : []),
            ...(data.can.jobs ? (["job"] as const) : []),
          ]}
          onDone={() => setWriting(false)}
        />
      )}
    </div>
  )
}

function PostCard({
  slug,
  post: p,
  can,
}: {
  slug: string
  post: Post
  can: Posts["can"]
}) {
  const client = useQueryClient()
  const [people, setPeople] = useState(false)
  const refresh = () =>
    client.invalidateQueries({ queryKey: ["org", slug, "alumni", "posts"] })
  const interest = useMutation({
    mutationFn: () =>
      api(`/orgs/${slug}/alumni/posts/${p.id}/interest`, { method: "POST" }),
    onSuccess: refresh,
    meta: { success: "Sent: the poster has your name, email and résumé link." },
  })
  const hide = useMutation({
    mutationFn: () =>
      api(`/orgs/${slug}/alumni/posts/${p.id}`, {
        method: "PATCH",
        body: { hidden: !p.hidden },
      }),
    onSuccess: refresh,
  })
  const remove = useMutation({
    mutationFn: () =>
      api(`/orgs/${slug}/alumni/posts/${p.id}`, { method: "DELETE" }),
    onSuccess: refresh,
    meta: { success: "Post deleted." },
  })
  const label =
    p.kind === "job"
      ? p.jobType === "internship"
        ? "Internship"
        : "Job"
      : p.kind === "event"
        ? "Event"
        : "Notice"
  const applyHref = p.apply.startsWith("https://")
    ? p.apply
    : p.apply
      ? `mailto:${p.apply}`
      : ""
  return (
    <Card>
      <article
        className="grid min-w-0 gap-2"
        data-testid="alumni-post"
        aria-label={p.title}
      >
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={p.kind === "job" ? "secondary" : "outline"}>
            {label}
          </Badge>
          {!p.open && <Badge variant="outline">Closed</Badge>}
          {p.hidden && <Badge variant="outline">Hidden</Badge>}
          <span className="text-caption">
            {p.author} · {formatDate(p.createdAt)}
          </span>
        </div>
        <h2 className="text-title-sm break-words text-ink">{p.title}</h2>
        {p.kind === "job" && (
          <p className="text-body-sm text-ink">
            {p.company}
            {p.location ? ` · ${p.location}` : ""}
            {p.closesOn ? ` · closes ${formatDate(p.closesOn)}` : ""}
          </p>
        )}
        {p.kind === "event" && p.startsAt && (
          <p className="text-body-sm text-ink">
            {formatDateTime(p.startsAt)}
            {p.location ? ` · ${p.location}` : ""}
          </p>
        )}
        {p.body && (
          <p className="text-body-sm break-words whitespace-pre-line text-body">
            {p.body}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-body-sm">
          {p.kind === "event" && p.link && p.open && (
            <a
              href={p.link}
              target="_blank"
              rel="noreferrer noopener"
              className="text-primary underline-offset-2 hover:underline"
            >
              Join online
            </a>
          )}
          {p.kind === "job" && applyHref && p.open && (
            <a
              href={applyHref}
              target="_blank"
              rel="noreferrer noopener"
              className="text-primary underline-offset-2 hover:underline"
            >
              How to apply
            </a>
          )}
          {p.kind === "job" && can.interest && p.open && (
            <Button
              size="sm"
              variant="outline"
              disabled={p.iAmInterested || interest.isPending}
              title="Sends your name, email and résumé link to whoever posted it"
              onClick={() => interest.mutate()}
            >
              {p.iAmInterested ? "Interest sent" : "I'm interested"}
            </Button>
          )}
          {p.interested !== null && p.kind === "job" && (
            <Button size="sm" variant="ghost" onClick={() => setPeople(true)}>
              {p.interested === 1
                ? "1 interested"
                : `${p.interested} interested`}
            </Button>
          )}
          <span className="ml-auto flex gap-2">
            {can.hide && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => hide.mutate()}
                disabled={hide.isPending}
              >
                {p.hidden ? "Show" : "Hide"}
              </Button>
            )}
            {(p.own || can.hide) && (
              <ConfirmButton
                size="sm"
                variant="ghost"
                title={`Delete "${p.title}"?`}
                description="It's gone for everyone, with who was interested."
                confirmLabel="Delete post"
                onConfirm={() => remove.mutate()}
              >
                Delete
              </ConfirmButton>
            )}
          </span>
        </div>
      </article>
      {people && (
        <InterestedDialog
          slug={slug}
          post={p}
          onDone={() => setPeople(false)}
        />
      )}
    </Card>
  )
}

function InterestedDialog({
  slug,
  post,
  onDone,
}: {
  slug: string
  post: Post
  onDone: () => void
}) {
  const { data, error } = useQuery({
    queryKey: ["org", slug, "alumni", "posts", post.id, "interests"],
    queryFn: () =>
      api<ApiResult<typeof interestsIn>>(
        `/orgs/${slug}/alumni/posts/${post.id}/interests`
      ),
  })
  return (
    <Dialog open onOpenChange={(open) => !open && onDone()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Interested in {post.title}</DialogTitle>
        </DialogHeader>
        {!data ? (
          <Loading error={error} />
        ) : data.people.length === 0 ? (
          <p className="text-body-sm text-body">Nobody yet.</p>
        ) : (
          <ul className="grid gap-2" data-testid="alumni-interested">
            {data.people.map((p) => (
              <li key={p.email} className="text-body-sm">
                <span className="text-ink">{p.name}</span> ·{" "}
                <a
                  href={`mailto:${p.email}`}
                  className="break-all text-primary underline-offset-2 hover:underline"
                >
                  {p.email}
                </a>
                {p.resume && (
                  <>
                    {" · "}
                    <a
                      href={p.resume}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="text-primary underline-offset-2 hover:underline"
                    >
                      Résumé
                    </a>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  )
}

function PostDialog({
  slug,
  kinds,
  onDone,
}: {
  slug: string
  kinds: readonly Kind[]
  onDone: () => void
}) {
  const client = useQueryClient()
  const [kind, setKind] = useState<Kind>(kinds[0] ?? "job")
  const [f, setF] = useState({
    title: "",
    body: "",
    company: "",
    jobType: "job",
    location: "",
    apply: "",
    closesOn: "",
    startsAt: "",
    endsAt: "",
    link: "",
  })
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) =>
    setF({ ...f, [k]: e.target.value })
  const iso = (local: string) => (local ? new Date(local).toISOString() : "")
  const save = useMutation({
    mutationFn: () =>
      api(`/orgs/${slug}/alumni/posts`, {
        body:
          kind === "notice"
            ? { kind, title: f.title, body: f.body }
            : kind === "event"
              ? {
                  kind,
                  title: f.title,
                  body: f.body,
                  startsAt: iso(f.startsAt),
                  endsAt: iso(f.endsAt),
                  location: f.location,
                  link: f.link,
                }
              : {
                  kind,
                  title: f.title,
                  body: f.body,
                  company: f.company,
                  jobType: f.jobType,
                  location: f.location,
                  apply: f.apply,
                  closesOn: f.closesOn || null,
                },
      }),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ["org", slug, "alumni", "posts"] })
      onDone()
    },
    meta: { success: "Posted.", quiet: true },
  })
  return (
    <Dialog open onOpenChange={(open) => !open && onDone()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>
            {kinds.length === 1 ? "Post a job or internship" : "New post"}
          </DialogTitle>
        </DialogHeader>
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            save.mutate()
          }}
        >
          {kinds.length > 1 && (
            <Field label="Kind">
              <SelectInput
                value={kind}
                onChange={(e) => setKind(e.target.value as Kind)}
              >
                {kinds.map((k) => (
                  <option key={k} value={k}>
                    {k === "notice"
                      ? "Notice"
                      : k === "event"
                        ? "Event"
                        : "Job or internship"}
                  </option>
                ))}
              </SelectInput>
            </Field>
          )}
          <Field label="Title">
            <TextInput required value={f.title} onChange={set("title")} />
          </Field>
          {kind === "job" && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Company">
                <TextInput
                  required
                  value={f.company}
                  onChange={set("company")}
                />
              </Field>
              <Field label="Type">
                <SelectInput value={f.jobType} onChange={set("jobType")}>
                  <option value="job">Job</option>
                  <option value="internship">Internship</option>
                </SelectInput>
              </Field>
              <Field label="Where">
                <TextInput value={f.location} onChange={set("location")} />
              </Field>
              <Field label="Closes on" help="Optional">
                <TextInput
                  type="date"
                  value={f.closesOn}
                  onChange={set("closesOn")}
                />
              </Field>
            </div>
          )}
          {kind === "job" && (
            <Field label="How to apply" help="An https address or an email">
              <TextInput required value={f.apply} onChange={set("apply")} />
            </Field>
          )}
          {kind === "event" && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Starts">
                <TextInput
                  type="datetime-local"
                  required
                  value={f.startsAt}
                  onChange={set("startsAt")}
                />
              </Field>
              <Field label="Ends">
                <TextInput
                  type="datetime-local"
                  required
                  value={f.endsAt}
                  onChange={set("endsAt")}
                />
              </Field>
              <Field label="Where">
                <TextInput value={f.location} onChange={set("location")} />
              </Field>
              <Field label="Online link" help="Optional, https">
                <TextInput type="url" value={f.link} onChange={set("link")} />
              </Field>
            </div>
          )}
          <Field label="Details">
            <TextArea rows={5} value={f.body} onChange={set("body")} />
          </Field>
          {kind !== "job" && (
            <p className="text-caption">Every alumnus here is told.</p>
          )}
          {save.error && (
            <FormMessage message={{ text: save.error.message, kind: "err" }} />
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onDone}>
              Cancel
            </Button>
            <Button type="submit" disabled={save.isPending}>
              Post
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
