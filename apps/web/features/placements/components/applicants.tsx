"use client"

import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query"
import { lakh } from "@workspace/judge"
import Link from "next/link"
import { useState } from "react"

import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import { Checkbox } from "@workspace/ui/components/checkbox"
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

import { Figure, Figures } from "@/components/figures"
import { JobProgress } from "@/components/job-progress"
import {
  Check,
  Field,
  FormMessage,
  SelectInput,
  TextArea,
  TextInput,
} from "@/components/form"
import { Card, Loading, Pager, Table } from "@/features/admin/components/shell"
import type { driveApplicants } from "@/features/placements/rounds"
import { api } from "@/lib/api/client"
import type { ApiResult } from "@/lib/api/types"
import { formatDateTime } from "@/lib/format"
import { orgPages } from "@/lib/paths"
import { useDebounced } from "@/lib/use-debounced"

import { APPLICATION } from "./my-placements"

type Data = ApiResult<typeof driveApplicants>
type Round = Data["rounds"][number]

/** A drive's applicants: rounds, moving people on, cut-offs, lists, offers. */
export function Applicants({
  slug,
  driveId,
}: {
  slug: string
  driveId: string
}) {
  const [filter, setFilter] = useState("")
  const [q, setQ] = useState("")
  const [page, setPage] = useState(1)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const search = useDebounced(q)
  const params = new URLSearchParams({ page: String(page) })
  if (filter.startsWith("round:")) params.set("round", filter.slice(6))
  else if (filter) params.set("status", filter)
  if (search) params.set("q", search)
  const key = ["org", slug, "placements", "applicants", driveId]
  const { data, error, isPlaceholderData } = useQuery({
    queryKey: [...key, filter, search, page],
    queryFn: () =>
      api<Data>(
        `/orgs/${slug}/placements/drives/${driveId}/applicants?${params.toString()}`
      ),
    placeholderData: keepPreviousData,
  })
  const client = useQueryClient()
  const refresh = () => {
    setPicked(new Set())
    void client.invalidateQueries({ queryKey: ["org", slug, "placements"] })
  }
  const roundId = filter.startsWith("round:")
    ? (data?.rounds[Number(filter.slice(6))]?.id ?? null)
    : null
  const move = useMutation({
    mutationFn: (action: "advance" | "reject") =>
      api<{ moved: number; skipped: number }>(
        `/orgs/${slug}/placements/drives/${driveId}/applicants/outcome`,
        { body: { studentIds: [...picked], action, roundId } }
      ),
    onSuccess: refresh,
    meta: { success: "Done." },
  })
  const [dialog, setDialog] = useState<
    | { kind: "contest" | "cutoff" | "list"; round: Round }
    | { kind: "offer" }
    | { kind: "export" }
    | null
  >(null)
  if (!data) return <Loading error={error} />
  const can = data.can.drives && data.drive.status !== "completed"
  const c = data.counts
  const pickable = data.items.filter(
    (a) => a.status === "in_process" || a.status === "selected"
  )
  const pickedRows = data.items.filter((a) => picked.has(a.studentId))
  const allPicked =
    pickable.length > 0 && pickable.every((a) => picked.has(a.studentId))
  return (
    <div className="grid min-w-0 gap-4 *:min-w-0">
      <Figures>
        <Figure label="Applied" value={String(c.applied)} />
        <Figure label="In process" value={String(c.inProcess)} />
        <Figure label="Selected" value={String(c.selected)} />
        <Figure
          label="Offers"
          value={String(c.offered + c.accepted + c.declined)}
          hint={`${c.accepted} accepted`}
        />
      </Figures>

      {data.rounds.length > 0 && (
        <div className="grid gap-3 md:grid-cols-2">
          {data.rounds.map((r) => (
            <RoundCard
              key={r.id}
              slug={slug}
              round={r}
              can={can}
              onPick={(kind) => setDialog({ kind, round: r })}
              onShow={() => {
                setFilter(`round:${r.index}`)
                setPage(1)
              }}
            />
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-end gap-2">
        <SelectInput
          aria-label="Show"
          className="w-full sm:w-56"
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value)
            setPage(1)
            setPicked(new Set())
          }}
        >
          <option value="">Everyone ({c.applied})</option>
          {data.rounds.map((r) => (
            <option key={r.id} value={`round:${r.index}`}>
              At {r.name} ({r.at})
            </option>
          ))}
          {data.rounds.length === 0 && (
            <option value="in_process">In process ({c.inProcess})</option>
          )}
          <option value="selected">Selected ({c.selected})</option>
          <option value="offered">Offer made ({c.offered})</option>
          <option value="accepted">Accepted ({c.accepted})</option>
          <option value="declined">Declined ({c.declined})</option>
          <option value="not_selected">Not selected ({c.notSelected})</option>
          <option value="withdrawn">Withdrawn ({c.withdrawn})</option>
        </SelectInput>
        <TextInput
          className="w-full sm:w-64"
          aria-label="Search applicants"
          placeholder="Name, email or admission no."
          value={q}
          onChange={(e) => {
            setQ(e.target.value)
            setPage(1)
          }}
        />
        {c.applied > 0 && (
          <Button
            variant="outline"
            onClick={() => setDialog({ kind: "export" })}
          >
            Download for the recruiter
          </Button>
        )}
      </div>

      {can && pickable.length > 0 && (
        <label className="flex w-fit items-center gap-2 text-body-sm text-body">
          <Checkbox
            aria-label="Choose everyone on this page"
            checked={allPicked}
            onCheckedChange={(v) =>
              setPicked(
                v ? new Set(pickable.map((a) => a.studentId)) : new Set()
              )
            }
          />
          Choose everyone on this page
        </label>
      )}

      {can && picked.size > 0 && (
        <div
          className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-muted px-3 py-2"
          data-testid="picked-bar"
        >
          <span className="text-body-sm text-ink">{picked.size} chosen</span>
          {pickedRows.some((a) => a.status === "in_process") && (
            <Button
              size="sm"
              disabled={move.isPending}
              onClick={() => move.mutate("advance")}
            >
              Move on
            </Button>
          )}
          {pickedRows.some((a) => a.status === "selected") && (
            <Button size="sm" onClick={() => setDialog({ kind: "offer" })}>
              Make offers
            </Button>
          )}
          <Button
            size="sm"
            variant="outline"
            disabled={move.isPending}
            onClick={() => move.mutate("reject")}
          >
            Turn down
          </Button>
        </div>
      )}

      {data.items.length === 0 ? (
        <p className="text-body-sm text-body">No applicants here.</p>
      ) : (
        <div className={isPlaceholderData ? "opacity-60" : undefined}>
          <Table
            headers={[
              "Applicant",
              "Where",
              ...data.rounds.map((r) => r.name),
              "Offer",
            ]}
          >
            {data.items.map((a) => (
              <tr key={a.studentId} data-testid="applicant">
                <td>
                  <span className="flex items-start gap-2">
                    {can &&
                      (a.status === "in_process" ||
                        a.status === "selected") && (
                        <Checkbox
                          className="mt-0.5"
                          aria-label={`Choose ${a.name}`}
                          checked={picked.has(a.studentId)}
                          onCheckedChange={(v) => {
                            const next = new Set(picked)
                            if (v) next.add(a.studentId)
                            else next.delete(a.studentId)
                            setPicked(next)
                          }}
                        />
                      )}
                    <span>
                      <span className="text-ink">{a.name}</span>
                      <span className="block text-caption">
                        {a.admissionNo ?? a.email}
                      </span>
                    </span>
                  </span>
                </td>
                <td>
                  <Badge
                    variant={
                      a.status === "not_selected" || a.status === "withdrawn"
                        ? "outline"
                        : "secondary"
                    }
                  >
                    {a.roundName ? `At ${a.roundName}` : APPLICATION[a.status]}
                  </Badge>
                </td>
                {data.rounds.map((r) => {
                  const res = a.results[r.id]
                  return (
                    <td key={r.id} className="tabular-nums">
                      {res
                        ? `${res.passed ? "Cleared" : "Not cleared"}${typeof res.score === "number" ? ` · ${res.score}` : ""}`
                        : "—"}
                    </td>
                  )
                })}
                <td>
                  {a.offeredOn ? (
                    <span className="grid gap-1">
                      <span className="tabular-nums">
                        {a.offerCtc !== null ? lakh(a.offerCtc) : "Offer made"}
                      </span>
                      {can && a.status === "offered" && (
                        <Decision
                          slug={slug}
                          driveId={driveId}
                          studentId={a.studentId}
                          name={a.name}
                          onDone={refresh}
                        />
                      )}
                    </span>
                  ) : (
                    "—"
                  )}
                </td>
              </tr>
            ))}
          </Table>
        </div>
      )}
      <Pager
        page={data.page}
        pages={data.pages}
        total={data.total}
        perPage={data.perPage}
        onPage={setPage}
      />

      {dialog?.kind === "contest" && (
        <ContestDialog
          slug={slug}
          driveId={driveId}
          round={dialog.round}
          onDone={() => setDialog(null)}
        />
      )}
      {dialog?.kind === "cutoff" && (
        <CutoffDialog
          slug={slug}
          driveId={driveId}
          round={dialog.round}
          onDone={() => {
            setDialog(null)
            refresh()
          }}
        />
      )}
      {dialog?.kind === "list" && (
        <ListDialog
          slug={slug}
          driveId={driveId}
          round={dialog.round}
          onDone={() => {
            setDialog(null)
            refresh()
          }}
        />
      )}
      {dialog?.kind === "export" && (
        <ExportDialog
          slug={slug}
          driveId={driveId}
          rounds={data.rounds}
          onDone={() => setDialog(null)}
        />
      )}
      {dialog?.kind === "offer" && (
        <OfferDialog
          slug={slug}
          driveId={driveId}
          studentIds={pickedRows
            .filter((a) => a.status === "selected")
            .map((a) => a.studentId)}
          internship={data.drive.kind === "internship"}
          ctc={data.drive.ctc}
          onDone={() => {
            setDialog(null)
            refresh()
          }}
        />
      )}
    </div>
  )
}

function RoundCard({
  slug,
  round: r,
  can,
  onPick,
  onShow,
}: {
  slug: string
  round: Round
  can: boolean
  onPick: (kind: "contest" | "cutoff" | "list") => void
  onShow: () => void
}) {
  return (
    <Card>
      <div className="grid gap-2" data-testid="applicant-round">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="font-medium text-body text-ink">
            {r.index + 1}. {r.name}
          </h3>
          <button
            type="button"
            className="text-body-sm text-primary underline-offset-2 hover:underline"
            onClick={onShow}
          >
            {r.at} at this round
          </button>
        </div>
        {r.kind === "contest" ? (
          r.contest ? (
            <p className="text-body-sm text-body">
              Coding test{" "}
              <Link
                className="text-primary underline-offset-2 hover:underline"
                href={orgPages(slug).manage(`/contests/${r.contest.id}`)}
              >
                {r.contest.title}
              </Link>
              {" · "}
              {r.contest.phase === "upcoming"
                ? `starts ${formatDateTime(r.contest.startsAt)}`
                : r.contest.phase === "live"
                  ? "running now"
                  : "ended"}
            </p>
          ) : (
            <p className="text-body-sm text-body">
              A coding test in GretLab. Make its contest, then add problems in
              the contest editor.
            </p>
          )
        ) : (
          <p className="text-body-sm text-body">
            Recorded by the office: choose who cleared it below, or paste a
            list.
          </p>
        )}
        {can && (
          <div className="flex flex-wrap gap-2">
            {r.kind === "contest" && !r.contest && (
              <Button size="sm" onClick={() => onPick("contest")}>
                Make the contest
              </Button>
            )}
            {r.kind === "contest" &&
              r.contest?.phase === "ended" &&
              r.at > 0 && (
                <Button size="sm" onClick={() => onPick("cutoff")}>
                  Apply cut-off
                </Button>
              )}
            {r.kind === "recorded" && r.at > 0 && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => onPick("list")}
              >
                Who cleared it
              </Button>
            )}
          </div>
        )}
      </div>
    </Card>
  )
}

/** "2026-12-10T10:00" in the browser's time, for a datetime-local field. */
const localInput = (d: Date) =>
  new Date(+d - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)

function ContestDialog({
  slug,
  driveId,
  round,
  onDone,
}: {
  slug: string
  driveId: string
  round: Round
  onDone: () => void
}) {
  const client = useQueryClient()
  const [startsAt, setStartsAt] = useState(() =>
    localInput(new Date(Date.now() + 86_400_000))
  )
  const [minutes, setMinutes] = useState("90")
  const make = useMutation({
    mutationFn: () =>
      api<{ id: string }>(
        `/orgs/${slug}/placements/drives/${driveId}/rounds/${round.id}/contest`,
        {
          body: {
            startsAt: new Date(startsAt).toISOString(),
            minutes: Number(minutes),
          },
        }
      ),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["org", slug, "placements"] })
      onDone()
    },
    meta: {
      success: "Contest made. Add its problems and publish it.",
      quiet: true,
    },
  })
  return (
    <Dialog open onOpenChange={(open) => !open && onDone()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Contest for {round.name}</DialogTitle>
        </DialogHeader>
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            make.mutate()
          }}
        >
          <p className="text-body-sm text-body">
            It's made as a draft, scored by points. Only applicants at this
            round can open it. Add problems and publish it from the contest
            editor.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Starts">
              <TextInput
                type="datetime-local"
                value={startsAt}
                onChange={(e) => setStartsAt(e.target.value)}
              />
            </Field>
            <Field label="Minutes">
              <TextInput
                type="number"
                min={10}
                max={1440}
                value={minutes}
                onChange={(e) => setMinutes(e.target.value)}
              />
            </Field>
          </div>
          {make.error && (
            <FormMessage message={{ text: make.error.message, kind: "err" }} />
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onDone}>
              Cancel
            </Button>
            <Button type="submit" disabled={make.isPending || !startsAt}>
              Make the contest
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function CutoffDialog({
  slug,
  driveId,
  round,
  onDone,
}: {
  slug: string
  driveId: string
  round: Round
  onDone: () => void
}) {
  const [minScore, setMinScore] = useState(
    round.minScore === null || round.minScore === undefined
      ? ""
      : String(round.minScore)
  )
  const [top, setTop] = useState(
    round.top === null || round.top === undefined ? "" : String(round.top)
  )
  const apply = useMutation({
    mutationFn: () =>
      api<{ through: number; notThrough: number }>(
        `/orgs/${slug}/placements/drives/${driveId}/rounds/${round.id}/cutoff`,
        {
          body: {
            minScore: minScore.trim() === "" ? null : Number(minScore),
            top: top.trim() === "" ? null : Number(top),
          },
        }
      ),
    onSuccess: onDone,
    meta: { success: "Cut-off applied.", quiet: true },
  })
  return (
    <Dialog open onOpenChange={(open) => !open && onDone()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Cut-off for {round.name}</DialogTitle>
        </DialogHeader>
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            apply.mutate()
          }}
        >
          <p className="text-body-sm text-body">
            The {round.at} applicants at this round who meet it move on; the
            rest are told they weren't shortlisted. Anyone who didn't take the
            test doesn't move on. Ties with the last place taken all move on.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Minimum score (optional)">
              <TextInput
                type="number"
                min={0}
                value={minScore}
                onChange={(e) => setMinScore(e.target.value)}
              />
            </Field>
            <Field label="Take the top (optional)">
              <TextInput
                type="number"
                min={1}
                value={top}
                onChange={(e) => setTop(e.target.value)}
              />
            </Field>
          </div>
          {apply.error && (
            <FormMessage message={{ text: apply.error.message, kind: "err" }} />
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onDone}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={
                apply.isPending || (minScore.trim() === "" && top.trim() === "")
              }
            >
              Apply cut-off
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function ListDialog({
  slug,
  driveId,
  round,
  onDone,
}: {
  slug: string
  driveId: string
  round: Round
  onDone: () => void
}) {
  const [text, setText] = useState("")
  const [others, setOthers] = useState<"reject" | "keep">("reject")
  const save = useMutation({
    mutationFn: () =>
      api<{ cleared: number; notCleared: number }>(
        `/orgs/${slug}/placements/drives/${driveId}/rounds/${round.id}/import`,
        { body: { text, others } }
      ),
    onSuccess: onDone,
    meta: { success: "Round recorded.", quiet: true },
  })
  const readFile = async (file: File | undefined) => {
    if (file) setText(await file.text())
  }
  return (
    <Dialog open onOpenChange={(open) => !open && onDone()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Who cleared {round.name}</DialogTitle>
        </DialogHeader>
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            save.mutate()
          }}
        >
          <Field
            label="Admission numbers or emails"
            help="Paste them, one or more a line, or choose the company's CSV."
          >
            <TextArea
              rows={6}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          </Field>
          <TextInput
            type="file"
            accept=".csv,.txt,text/csv,text/plain"
            aria-label="Choose a CSV file"
            onChange={(e) => void readFile(e.target.files?.[0])}
          />
          <RadioGroup
            value={others}
            onValueChange={(v) => setOthers(v as typeof others)}
            className="gap-2"
          >
            <label className="flex items-center gap-2 text-body-sm">
              <RadioGroupItem value="reject" aria-label="Turn down the rest" />
              The {round.at} others at this round didn't clear it
            </label>
            <label className="flex items-center gap-2 text-body-sm">
              <RadioGroupItem value="keep" aria-label="Leave the rest" />
              Leave the others at this round for now
            </label>
          </RadioGroup>
          {save.error && (
            <FormMessage message={{ text: save.error.message, kind: "err" }} />
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onDone}>
              Cancel
            </Button>
            <Button type="submit" disabled={save.isPending || !text.trim()}>
              Record the round
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function OfferDialog({
  slug,
  driveId,
  studentIds,
  internship,
  ctc,
  onDone,
}: {
  slug: string
  driveId: string
  studentIds: string[]
  internship: boolean
  ctc: number
  onDone: () => void
}) {
  const [pay, setPay] = useState(String(ctc))
  const [day, setDay] = useState(() => localInput(new Date()).slice(0, 10))
  const [note, setNote] = useState("")
  const make = useMutation({
    mutationFn: () =>
      api<{ offered: number }>(
        `/orgs/${slug}/placements/drives/${driveId}/offers`,
        {
          body: {
            studentIds,
            ctc: internship ? null : Number(pay),
            offeredOn: day,
            note,
          },
        }
      ),
    onSuccess: onDone,
    meta: { success: "Offers made.", quiet: true },
  })
  return (
    <Dialog open onOpenChange={(open) => !open && onDone()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {studentIds.length === 1
              ? "Make an offer"
              : `Make ${studentIds.length} offers`}
          </DialogTitle>
        </DialogHeader>
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            make.mutate()
          }}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            {!internship && (
              <Field label="Package (lakh a year)">
                <TextInput
                  type="number"
                  min={0}
                  step="0.01"
                  value={pay}
                  onChange={(e) => setPay(e.target.value)}
                />
              </Field>
            )}
            <Field label="Offered on">
              <TextInput
                type="date"
                value={day}
                onChange={(e) => setDay(e.target.value)}
              />
            </Field>
          </div>
          <Field label="Note (optional)">
            <TextInput value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
          {make.error && (
            <FormMessage message={{ text: make.error.message, kind: "err" }} />
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onDone}>
              Cancel
            </Button>
            <Button type="submit" disabled={make.isPending || !day}>
              Make {studentIds.length === 1 ? "the offer" : "the offers"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function Decision({
  slug,
  driveId,
  studentId,
  name,
  onDone,
}: {
  slug: string
  driveId: string
  studentId: string
  name: string
  onDone: () => void
}) {
  const record = useMutation({
    mutationFn: (decision: "accept" | "decline") =>
      api(
        `/orgs/${slug}/placements/drives/${driveId}/applicants/${studentId}/decision`,
        { body: { decision } }
      ),
    onSuccess: onDone,
    meta: { success: "Recorded." },
  })
  return (
    <span className="flex gap-1">
      <Button
        size="sm"
        variant="outline"
        aria-label={`${name} accepted`}
        disabled={record.isPending}
        onClick={() => record.mutate("accept")}
      >
        Accepted
      </Button>
      <Button
        size="sm"
        variant="ghost"
        aria-label={`${name} declined`}
        disabled={record.isPending}
        onClick={() => record.mutate("decline")}
      >
        Declined
      </Button>
    </span>
  )
}

function ExportDialog({
  slug,
  driveId,
  rounds,
  onDone,
}: {
  slug: string
  driveId: string
  rounds: Round[]
  onDone: () => void
}) {
  const [which, setWhich] = useState("")
  const [phone, setPhone] = useState(false)
  // Made in the background (features/jobs), so a drive of any size downloads.
  const [job, setJob] = useState<string | null>(null)
  const start = useMutation({
    mutationFn: () =>
      api<{ job: string }>(
        `/orgs/${slug}/placements/drives/${driveId}/export`,
        {
          body: {
            ...(which.startsWith("round:")
              ? { round: Number(which.slice(6)) }
              : which
                ? { status: which }
                : {}),
            phone,
          },
        }
      ),
    onSuccess: (r) => setJob(r.job),
  })
  return (
    <Dialog open onOpenChange={(open) => !open && onDone()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Download for the recruiter</DialogTitle>
        </DialogHeader>
        {job ? (
          <JobProgress id={job} label="Applicants export" onClose={onDone} />
        ) : (
          <div className="grid gap-3">
            <p className="text-body-sm text-body">
              A spreadsheet of the applicants: name, email, admission and
              university numbers, class, CGPA, backlogs, résumé, skills, coding
              record and each round's result. The download is recorded in the
              activity log.
            </p>
            <Field label="Who">
              <SelectInput
                value={which}
                onChange={(e) => setWhich(e.target.value)}
              >
                <option value="">Every applicant</option>
                {rounds.map((r) => (
                  <option key={r.id} value={`round:${r.index}`}>
                    At {r.name}
                  </option>
                ))}
                <option value="selected">Selected</option>
                <option value="offered">Offer made</option>
                <option value="accepted">Offer accepted</option>
              </SelectInput>
            </Field>
            <Check
              checked={phone}
              onCheckedChange={setPhone}
              label="Include phone numbers (only if the recruiter needs them)"
            />
            {start.error && (
              <FormMessage
                message={{ text: start.error.message, kind: "err" }}
              />
            )}
          </div>
        )}
        {!job && (
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onDone}>
              Cancel
            </Button>
            <Button disabled={start.isPending} onClick={() => start.mutate()}>
              Download CSV
            </Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  )
}
