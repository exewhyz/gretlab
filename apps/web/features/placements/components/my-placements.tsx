"use client"

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { lakh } from "@workspace/judge"
import { useState } from "react"

import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@workspace/ui/components/collapsible"

import { ConfirmButton } from "@/components/confirm"
import { Figure, Figures } from "@/components/figures"
import {
  Check,
  Field,
  FormMessage,
  SelectInput,
  TextArea,
  TextInput,
} from "@/components/form"
import { Markdown } from "@/components/markdown"
import { Card, Loading, PageTitle } from "@/features/admin/components/shell"
import type { myPlacements } from "@/features/placements/students"
import { api } from "@/lib/api/client"
import type { ApiResult } from "@/lib/api/types"
import { formatDate, formatDateTime } from "@/lib/format"

import { pay } from "./office"

type Data = ApiResult<typeof myPlacements>
type Drive = Data["drives"][number]

const FROM: Record<string, string> = {
  university: "from your university results",
  college: "from your grade cards",
  office: "set by the placement office",
}

export const APPLICATION: Record<string, string> = {
  in_process: "In process",
  not_selected: "Not selected",
  selected: "Selected",
  offered: "Offer made",
  accepted: "Offer accepted",
  declined: "Offer declined",
  withdrawn: "Withdrawn",
}

/** A student's placements: their standing, their profile, and the drives that are for them. */
export function MyPlacements({ slug }: { slug: string }) {
  const key = ["org", slug, "placements", "me"]
  const { data, error } = useQuery({
    queryKey: key,
    queryFn: () => api<Data>(`/orgs/${slug}/placements/me`),
  })
  if (!data) return <Loading error={error} />
  const s = data.standing
  const open = data.drives.filter((d) => !d.application)
  const applied = data.drives.filter((d) => d.application)
  return (
    <div className="grid min-w-0 gap-6 *:min-w-0" data-testid="my-placements">
      <PageTitle>Placements</PageTitle>
      <Figures>
        <Figure
          label="CGPA"
          value={s.cgpa === null ? "—" : s.cgpa.toFixed(2)}
          hint={s.cgpaFrom ? FROM[s.cgpaFrom] : "No published results yet"}
        />
        <Figure
          label="Backlogs"
          value={s.backlogs === null ? "—" : String(s.backlogs)}
          tone={s.backlogs ? "bad" : undefined}
        />
        <Figure
          label="Passing out"
          value={s.passingYear ? String(s.passingYear) : "—"}
          hint={s.passingYear ? undefined : "The placement office sets it"}
        />
        <Figure
          label="Problems solved"
          value={String(data.coding.solved)}
          hint={
            data.coding.rating === null
              ? "No contest rating yet"
              : `Contest rating ${data.coding.rating}`
          }
        />
        {s.bestOfferCtc !== null && (
          <Figure label="Best offer" value={lakh(s.bestOfferCtc)} tone="good" />
        )}
      </Figures>

      {data.profile.optedOut && (
        <p className="rounded-md border border-border bg-muted px-3 py-2 text-body-sm text-body">
          You've opted out of placements, so you can't apply to drives. Change
          it in your placement profile below.
        </p>
      )}

      <section className="grid gap-3">
        <h2 className="text-title-sm text-ink">Open drives</h2>
        {open.length === 0 ? (
          <p className="text-body-sm text-body">
            No drives are open for your class right now. You'll be told when one
            you're eligible for opens.
          </p>
        ) : (
          open.map((d) => <DriveCard key={d.id} slug={slug} drive={d} />)
        )}
      </section>

      {applied.length > 0 && (
        <section className="grid gap-3">
          <h2 className="text-title-sm text-ink">Your applications</h2>
          {applied.map((d) => (
            <DriveCard key={d.id} slug={slug} drive={d} />
          ))}
        </section>
      )}

      <ProfileForm slug={slug} profile={data.profile} />
    </div>
  )
}

function DriveCard({ slug, drive: d }: { slug: string; drive: Drive }) {
  const client = useQueryClient()
  const done = () =>
    client.invalidateQueries({ queryKey: ["org", slug, "placements", "me"] })
  const apply = useMutation({
    mutationFn: () =>
      api(`/orgs/${slug}/placements/drives/${d.id}/application`, {
        method: "POST",
      }),
    onSuccess: done,
    meta: { success: `Applied to ${d.company}.` },
  })
  const withdraw = useMutation({
    mutationFn: () =>
      api(`/orgs/${slug}/placements/drives/${d.id}/application`, {
        method: "DELETE",
      }),
    onSuccess: done,
    meta: { success: "Application withdrawn." },
  })
  const answer = useMutation({
    mutationFn: (decision: "accept" | "decline") =>
      api(`/orgs/${slug}/placements/drives/${d.id}/application`, {
        method: "PUT",
        body: { decision },
      }),
    onSuccess: done,
    meta: { success: "Answer recorded." },
  })
  const a = d.application
  return (
    <Card>
      <article className="grid gap-3" data-testid="student-drive">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="font-medium text-body text-ink">
              {d.company}: {d.title}
            </h3>
            <p className="text-caption">
              {[
                d.role,
                d.kind === "internship" ? "Internship" : "Full time",
                d.location,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          </div>
          <span className="font-medium text-body text-ink tabular-nums">
            {pay(d)}
          </span>
        </div>
        <p className="text-caption">
          {d.window === "soon"
            ? `Applications open ${formatDateTime(d.opensAt)}`
            : d.window === "open"
              ? `Apply by ${formatDateTime(d.closesAt)}`
              : `Applications closed ${formatDate(d.closesAt)}`}
          {d.rounds.length > 0 && ` · Rounds: ${d.rounds.join(", ")}`}
        </p>
        {a ? (
          <div className="flex flex-wrap items-center gap-2">
            <Badge
              variant={
                a.status === "not_selected" || a.status === "withdrawn"
                  ? "outline"
                  : "secondary"
              }
            >
              {APPLICATION[a.status]}
            </Badge>
            {a.roundName && (
              <span className="text-body-sm text-body">At: {a.roundName}</span>
            )}
            {a.offerCtc !== null && (
              <span className="text-body-sm text-body">
                Offer: {lakh(a.offerCtc)}
              </span>
            )}
            {a.status === "offered" && (
              <>
                <Button
                  size="sm"
                  disabled={answer.isPending}
                  onClick={() => answer.mutate("accept")}
                >
                  Accept offer
                </Button>
                <ConfirmButton
                  size="sm"
                  variant="ghost"
                  title={`Decline ${d.company}'s offer?`}
                  description="The placement office is told. This can't be undone."
                  confirmLabel="Decline offer"
                  onConfirm={() => answer.mutate("decline")}
                >
                  Decline
                </ConfirmButton>
              </>
            )}
            {a.canWithdraw && (
              <ConfirmButton
                size="sm"
                variant="ghost"
                title={`Withdraw from ${d.company}?`}
                description="You can't apply to this drive again."
                confirmLabel="Withdraw"
                onConfirm={() => withdraw.mutate()}
              >
                Withdraw
              </ConfirmButton>
            )}
          </div>
        ) : d.eligible ? (
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="secondary">You're eligible</Badge>
            {d.canApply && (
              <Button
                size="sm"
                disabled={apply.isPending}
                onClick={() => apply.mutate()}
              >
                Apply
              </Button>
            )}
          </div>
        ) : (
          <div className="grid gap-1" data-testid="not-eligible">
            <Badge variant="outline" className="w-fit">
              Not eligible
            </Badge>
            <ul className="list-disc pl-5 text-body-sm text-body">
              {d.reasons.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          </div>
        )}
        {d.description && (
          <Collapsible>
            <CollapsibleTrigger className="w-fit text-body-sm text-primary underline-offset-2 hover:underline">
              About the role
            </CollapsibleTrigger>
            <CollapsibleContent className="pt-2">
              <Markdown text={d.description} />
            </CollapsibleContent>
          </Collapsible>
        )}
      </article>
    </Card>
  )
}

function ProfileForm({
  slug,
  profile,
}: {
  slug: string
  profile: Data["profile"]
}) {
  const client = useQueryClient()
  const [form, setForm] = useState(profile)
  const save = useMutation({
    mutationFn: () =>
      api(`/orgs/${slug}/placements/me`, { method: "PUT", body: form }),
    onSuccess: () =>
      client.invalidateQueries({ queryKey: ["org", slug, "placements", "me"] }),
    meta: { success: "Profile saved.", quiet: true },
  })
  return (
    <Card>
      <form
        className="grid max-w-2xl gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          save.mutate()
        }}
      >
        <div>
          <h2 className="text-title-sm text-ink">Your placement profile</h2>
          <p className="text-body-sm text-body">
            The placement office sends it to recruiters with your CGPA and
            coding record.
          </p>
        </div>
        <Field label="Résumé link" help="A link anyone with it can open.">
          <TextInput
            value={form.resumeUrl}
            placeholder="https://…"
            onChange={(e) => setForm({ ...form, resumeUrl: e.target.value })}
          />
        </Field>
        <Field label="Skills" help="Separated by commas.">
          <TextInput
            value={form.skills}
            placeholder="Java, SQL, React"
            onChange={(e) => setForm({ ...form, skills: e.target.value })}
          />
        </Field>
        <Field label="A note for recruiters (optional)">
          <TextArea
            rows={3}
            value={form.note}
            onChange={(e) => setForm({ ...form, note: e.target.value })}
          />
        </Field>
        <Field
          label="After graduating"
          help="If you're going on to higher studies or starting something of your own."
        >
          <SelectInput
            value={form.progression}
            onChange={(e) =>
              setForm({
                ...form,
                progression: e.target.value as typeof form.progression,
              })
            }
          >
            <option value="">A job, or not decided</option>
            <option value="higher_studies">Higher studies</option>
            <option value="self_employed">Self-employed or a startup</option>
          </SelectInput>
        </Field>
        {form.progression && (
          <Field label="Where (optional)">
            <TextInput
              value={form.progressionNote}
              placeholder={
                form.progression === "higher_studies"
                  ? "M.Tech at IIT Madras"
                  : "Your company"
              }
              onChange={(e) =>
                setForm({ ...form, progressionNote: e.target.value })
              }
            />
          </Field>
        )}
        <Check
          checked={form.optedOut}
          onCheckedChange={(v) => setForm({ ...form, optedOut: v })}
          label="I'm opting out of placements (higher studies, a job already, or other plans)"
        />
        {save.error && (
          <FormMessage message={{ text: save.error.message, kind: "err" }} />
        )}
        <div>
          <Button type="submit" disabled={save.isPending}>
            Save profile
          </Button>
        </div>
      </form>
    </Card>
  )
}
