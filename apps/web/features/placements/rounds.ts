import { randomUUID } from "node:crypto"

import {
  contests,
  getDb,
  placementApplications,
  placementCompanies,
  placementDrives,
  sql,
  studentRecords,
  users,
  type PlacementRound,
  type User,
} from "@workspace/db"
import {
  computeLeaderboard,
  cutoff,
  lakh,
  placementNext,
  readClearedList,
  type PlacementStatus,
} from "@workspace/judge"
import { z } from "zod"

import { boardInputs } from "@/features/contests/server"
import { dbNow } from "@/features/exams/sittings"
import { notify } from "@/features/notifications/server"
import { writeAudit, type OrgContext } from "@/features/orgs/server"
import { ApiError, notFound } from "@/lib/api/route"
import { likeTerm, paged, type PageQuery } from "@/lib/api/paging"
import { orgPages } from "@/lib/paths"

import type {
  clearedListSchema,
  cutoffSchema,
  decisionSchema,
  offerSchema,
  outcomeSchema,
  roundContestSchema,
} from "./schemas"
import { driveIn, placementContext } from "./server"

/*
 * A drive's applicants and their rounds, for the placement office: who's where, moving them on
 * or turning them down (by hand, by a contest round's cut-off, or from a list of who cleared a
 * recorded round), offers, and accepting or declining them. Every move goes through
 * placementNext (packages/judge/src/placement.ts) and checks the application is still where it
 * was, so two offices acting at once can't move anyone twice. Students are told at each step.
 */

const { and, asc, eq, sql: raw } = { ...sql, sql: sql.sql }

type Drive = typeof placementDrives.$inferSelect
type Application = typeof placementApplications.$inferSelect

async function office(slug: string, user: User, write: boolean) {
  const { ctx, can } = await placementContext(slug, user)
  if (!(write ? can.drives : can.view))
    throw new ApiError(
      403,
      "forbidden",
      "Running placements isn't part of your role."
    )
  return { ctx, can }
}

async function companyName(drive: Drive) {
  const [c] = await getDb()
    .select({ name: placementCompanies.name })
    .from(placementCompanies)
    .where(eq(placementCompanies.id, drive.companyId))
  return c?.name ?? "The company"
}

function roundOf(drive: Drive, roundId: string) {
  const index = drive.rounds.findIndex((r) => r.id === roundId)
  if (index < 0) throw notFound("No such round in this drive.")
  return { round: drive.rounds[index]!, index }
}

/* ---------- the applicants ---------- */

/**
 * A drive's applicants, 50 a page (?status, ?round as an index, ?q by name, email or admission
 * number), with each round's counts and a contest round's contest.
 */
export async function driveApplicants(
  slug: string,
  user: User,
  driveId: string,
  query: PageQuery & { status?: string; round?: number }
) {
  const { ctx, can } = await office(slug, user, false)
  const drive = await driveIn(ctx, driveId)
  const db = getDb()
  const where = and(
    eq(placementApplications.driveId, drive.id),
    query.status
      ? eq(placementApplications.status, query.status as Application["status"])
      : undefined,
    query.round !== undefined
      ? and(
          eq(placementApplications.status, "in_process"),
          eq(placementApplications.round, query.round)
        )
      : undefined,
    query.q
      ? raw`(${users.name} ilike ${likeTerm(query.q)} or ${users.email} ilike ${likeTerm(query.q)}
          or ${studentRecords.admissionNo} ilike ${likeTerm(query.q)})`
      : undefined
  )
  const base = () =>
    db
      .select({
        application: placementApplications,
        name: users.name,
        email: users.email,
        admissionNo: studentRecords.admissionNo,
      })
      .from(placementApplications)
      .innerJoin(users, eq(users.id, placementApplications.studentId))
      .leftJoin(
        studentRecords,
        and(
          eq(studentRecords.orgId, ctx.org.id),
          eq(studentRecords.userId, placementApplications.studentId)
        )
      )
  const [page, counts, linked] = await Promise.all([
    paged({
      page: query.page ?? 1,
      perPage: 50,
      count: async () =>
        (
          await db
            .select({ n: raw<number>`count(*)::int` })
            .from(placementApplications)
            .innerJoin(users, eq(users.id, placementApplications.studentId))
            .leftJoin(
              studentRecords,
              and(
                eq(studentRecords.orgId, ctx.org.id),
                eq(studentRecords.userId, placementApplications.studentId)
              )
            )
            .where(where)
        )[0]!.n,
      rows: (limit, offset) =>
        base()
          .where(where)
          .orderBy(asc(users.name), asc(users.email))
          .limit(limit)
          .offset(offset),
    }),
    db
      .select({
        status: placementApplications.status,
        round: placementApplications.round,
        n: raw<number>`count(*)::int`,
      })
      .from(placementApplications)
      .where(eq(placementApplications.driveId, drive.id))
      .groupBy(placementApplications.status, placementApplications.round),
    db
      .select({
        id: contests.id,
        slug: contests.slug,
        title: contests.title,
        startsAt: contests.startsAt,
        endsAt: contests.endsAt,
        roundId: contests.placementRoundId,
      })
      .from(contests)
      .where(
        and(
          eq(contests.placementDriveId, drive.id),
          eq(contests.orgId, ctx.org.id)
        )
      ),
  ])
  const now = await dbNow()
  const at = (status: string, round?: number) =>
    counts
      .filter(
        (c) => c.status === status && (round === undefined || c.round === round)
      )
      .reduce((n, c) => n + c.n, 0)
  return {
    ...page,
    can,
    drive: {
      id: drive.id,
      title: drive.title,
      kind: drive.kind,
      ctc: drive.ctc,
      status: drive.status,
    },
    rounds: drive.rounds.map((r, index) => {
      const contest = linked.find((c) => c.roundId === r.id) ?? null
      return {
        ...r,
        index,
        at: at("in_process", index),
        contest: contest && {
          ...contest,
          phase:
            now < contest.startsAt
              ? ("upcoming" as const)
              : now < contest.endsAt
                ? ("live" as const)
                : ("ended" as const),
        },
      }
    }),
    counts: {
      applied: counts.reduce((n, c) => n + c.n, 0),
      inProcess: at("in_process"),
      selected: at("selected"),
      offered: at("offered"),
      accepted: at("accepted"),
      declined: at("declined"),
      notSelected: at("not_selected"),
      withdrawn: at("withdrawn"),
    },
    items: page.items.map((r) => {
      const a = r.application
      return {
        studentId: a.studentId,
        name: r.name ?? r.email,
        email: r.email,
        admissionNo: r.admissionNo,
        status: a.status,
        round: a.round,
        roundName:
          a.status === "in_process"
            ? (drive.rounds[a.round]?.name ?? null)
            : null,
        results: a.results,
        offerCtc: a.offerCtc,
        offeredOn: a.offeredOn,
        offerNote: a.offerNote,
        appliedAt: a.appliedAt,
      }
    }),
  }
}

/* ---------- moving applicants ---------- */

type Move = {
  application: Application
  to: { status: PlacementStatus; round: number }
  /** The round whose result this records, with its score. */
  result?: { roundId: string; passed: boolean; score: number | null }
  offer?: { ctc: number | null; offeredOn: string; note: string }
}

/**
 * Writes moves in one statement, each only if its application is still where it was read.
 * Returns the moves that happened.
 */
async function applyMoves(moves: Move[]) {
  if (moves.length === 0) return []
  // Every column goes as text and is cast here: the driver sends an array of booleans or
  // numbers as a single value, which Postgres can't read as an array.
  const col = (f: (m: Move) => string | number | boolean | null | undefined) =>
    raw.param(
      moves.map((m) => {
        const v = f(m)
        return v === null || v === undefined ? null : String(v)
      })
    )
  const rows = await getDb().execute<{ id: string }>(raw`
    update placement_applications a set
      status = v.status,
      round = v.round::int,
      results = case when v.round_id is null then a.results
        else a.results || jsonb_build_object(v.round_id,
          jsonb_strip_nulls(jsonb_build_object('passed', v.passed::boolean, 'score', v.score::float8))) end,
      offer_ctc = case when v.offer::boolean then v.ctc::float8 else a.offer_ctc end,
      offered_on = case when v.offer::boolean then v.offered_on else a.offered_on end,
      offer_note = case when v.offer::boolean then v.note else a.offer_note end,
      updated_at = now()
    from unnest(
      ${col((m) => m.application.id)}::text[],
      ${col((m) => m.application.status)}::text[],
      ${col((m) => m.application.round)}::text[],
      ${col((m) => m.to.status)}::text[],
      ${col((m) => m.to.round)}::text[],
      ${col((m) => m.result?.roundId)}::text[],
      ${col((m) => m.result?.passed)}::text[],
      ${col((m) => m.result?.score)}::text[],
      ${col((m) => Boolean(m.offer))}::text[],
      ${col((m) => m.offer?.ctc)}::text[],
      ${col((m) => m.offer?.offeredOn)}::text[],
      ${col((m) => m.offer?.note ?? "")}::text[]
    ) as v(id, from_status, from_round, status, round, round_id, passed, score, offer, ctc, offered_on, note)
    where a.id = v.id::uuid and a.status = v.from_status and a.round = v.from_round::int
    returning a.id`)
  const done = new Set(rows.map((r) => r.id))
  return moves.filter((m) => done.has(m.application.id))
}

/** Tells each student where they now are. */
async function tellMoved(ctx: OrgContext, drive: Drive, moved: Move[]) {
  if (moved.length === 0) return
  const company = await companyName(drive)
  const href = orgPages(ctx.org.slug).placements
  const groups = new Map<string, string[]>()
  for (const m of moved) {
    const key = `${m.to.status}:${m.to.round}`
    groups.set(key, [...(groups.get(key) ?? []), m.application.studentId])
  }
  for (const [key, ids] of groups) {
    const [status, round] = key.split(":") as [PlacementStatus, string]
    const words =
      status === "in_process"
        ? {
            title: `${company}: you're through to ${drive.rounds[Number(round)]?.name ?? "the next round"}`,
            body: drive.title,
          }
        : status === "selected"
          ? {
              title: `${company}: you've been selected`,
              body: `${drive.title}. The placement office will make the offer.`,
            }
          : status === "not_selected"
            ? {
                title: `${company}: not shortlisted this time`,
                body: drive.title,
              }
            : status === "offered"
              ? {
                  title: `${company} has made you an offer`,
                  body: `${drive.title}. Accept or decline it on your placements page.`,
                }
              : null
    if (words)
      await notify(ids, {
        kind: "placement",
        orgId: ctx.org.id,
        href,
        ...words,
      })
  }
}

async function applicationsOf(drive: Drive, studentIds: string[]) {
  return getDb()
    .select()
    .from(placementApplications)
    .where(
      and(
        eq(placementApplications.driveId, drive.id),
        sql.inArray(placementApplications.studentId, studentIds)
      )
    )
}

/** Moves the chosen applicants on, or turns them down. Anyone not where it says is skipped. */
export async function decideApplicants(
  slug: string,
  user: User,
  driveId: string,
  input: z.infer<typeof outcomeSchema>
) {
  const { ctx } = await office(slug, user, true)
  const drive = await driveIn(ctx, driveId)
  const index =
    input.roundId === null ? null : roundOf(drive, input.roundId).index
  const apps = await applicationsOf(drive, input.studentIds)
  const moves: Move[] = []
  for (const a of apps) {
    if (index !== null && (a.status !== "in_process" || a.round !== index))
      continue
    const next = placementNext(a.status, input.action, {
      round: a.round,
      rounds: drive.rounds.length,
    })
    if (!next.ok) continue
    moves.push({
      application: a,
      to: next,
      result:
        input.roundId === null
          ? undefined
          : {
              roundId: input.roundId,
              passed: input.action === "advance",
              score: null,
            },
    })
  }
  const moved = await applyMoves(moves)
  const verb = input.action === "advance" ? "Moved on" : "Turned down"
  if (moved.length)
    await writeAudit(
      ctx,
      "placement.round",
      `${drive.title}: ${verb} ${moved.length} ${moved.length === 1 ? "applicant" : "applicants"}${index === null ? "" : ` at ${drive.rounds[index]!.name}`}`
    )
  await tellMoved(ctx, drive, moved)
  return {
    moved: moved.length,
    skipped: input.studentIds.length - moved.length,
  }
}

/* ---------- contest rounds ---------- */

/** Makes a contest round's contest: a draft the office fills with problems in the contest editor. */
export async function createRoundContest(
  slug: string,
  user: User,
  driveId: string,
  roundId: string,
  input: z.infer<typeof roundContestSchema>
) {
  const { ctx } = await office(slug, user, true)
  const drive = await driveIn(ctx, driveId)
  const { round } = roundOf(drive, roundId)
  if (round.kind !== "contest")
    throw new ApiError(
      409,
      "not_a_contest_round",
      "This round isn't a contest."
    )
  const company = await companyName(drive)
  const db = getDb()
  return db.transaction(async (tx) => {
    // One contest a round, even with two offices pressing at once.
    const [locked] = await tx
      .select({ rounds: placementDrives.rounds })
      .from(placementDrives)
      .where(eq(placementDrives.id, drive.id))
      .for("update")
    const current = (locked?.rounds ?? []).find((r) => r.id === roundId)
    if (!current) throw notFound("No such round in this drive.")
    if (current.contestId)
      throw new ApiError(
        409,
        "has_contest",
        "This round already has its contest."
      )
    const startsAt = new Date(input.startsAt)
    const [contest] = await tx
      .insert(contests)
      .values({
        slug: `placement-${randomUUID().slice(0, 8)}`,
        title: `${company}: ${round.name}`,
        description: `The ${round.name} of ${company}'s ${drive.title}. Only applicants at this round can take part.`,
        startsAt,
        endsAt: new Date(+startsAt + input.minutes * 60_000),
        scoring: "ioi",
        orgId: ctx.org.id,
        // For the drive's classes (so it shows only in theirs); taken only by applicants.
        audience: drive.audience.length ? [drive.audience] : [],
        published: false,
        placementDriveId: drive.id,
        placementRoundId: round.id,
      })
      .returning()
    const rounds: PlacementRound[] = locked!.rounds.map((r) =>
      r.id === roundId ? { ...r, contestId: contest!.id } : r
    )
    await tx
      .update(placementDrives)
      .set({ rounds, updatedAt: new Date() })
      .where(eq(placementDrives.id, drive.id))
    await writeAudit(
      ctx,
      "placement.round",
      `${drive.title}: made the contest for ${round.name}`
    )
    return { id: contest!.id, slug: contest!.slug }
  })
}

/**
 * Applies a contest round's cut-off once the contest has ended: applicants at the round with
 * at least the minimum score and/or within the top N move on, the rest are turned down. Each
 * keeps their score. Saves the cut-off on the round.
 */
export async function applyCutoff(
  slug: string,
  user: User,
  driveId: string,
  roundId: string,
  input: z.infer<typeof cutoffSchema>
) {
  const { ctx } = await office(slug, user, true)
  const drive = await driveIn(ctx, driveId)
  const { round, index } = roundOf(drive, roundId)
  if (round.kind !== "contest")
    throw new ApiError(
      409,
      "not_a_contest_round",
      "This round isn't a contest."
    )
  const [contest] = round.contestId
    ? await getDb()
        .select()
        .from(contests)
        .where(
          and(eq(contests.id, round.contestId), eq(contests.orgId, ctx.org.id))
        )
    : []
  if (!contest)
    throw new ApiError(409, "no_contest", "Make this round's contest first.")
  if ((await dbNow()) < contest.endsAt)
    throw new ApiError(
      409,
      "not_ended",
      "Apply the cut-off once the contest has ended."
    )
  const { config, participants, entries } = await boardInputs(contest)
  const board = computeLeaderboard(config, participants, entries, false)
  const scoreOf = new Map(board.map((row) => [row.user.id, row.score]))
  const apps = (
    await getDb()
      .select()
      .from(placementApplications)
      .where(
        and(
          eq(placementApplications.driveId, drive.id),
          eq(placementApplications.status, "in_process"),
          eq(placementApplications.round, index)
        )
      )
  ).map((a) => ({ a, score: scoreOf.get(a.studentId) ?? null }))
  const through = cutoff(
    apps.map(({ a, score }) => ({ id: a.studentId, score })),
    input
  )
  const moves: Move[] = []
  for (const { a, score } of apps) {
    const passed = through.has(a.studentId)
    const next = placementNext(a.status, passed ? "advance" : "reject", {
      round: a.round,
      rounds: drive.rounds.length,
    })
    if (next.ok)
      moves.push({
        application: a,
        to: next,
        result: { roundId, passed, score },
      })
  }
  const moved = await applyMoves(moves)
  await getDb()
    .update(placementDrives)
    .set({
      rounds: drive.rounds.map((r) =>
        r.id === roundId
          ? { ...r, minScore: input.minScore, top: input.top }
          : r
      ),
      updatedAt: new Date(),
    })
    .where(eq(placementDrives.id, drive.id))
  const passed = moved.filter((m) => m.result?.passed).length
  await writeAudit(
    ctx,
    "placement.round",
    `${drive.title}: cut-off for ${round.name} (${[
      input.minScore !== null ? `at least ${input.minScore}` : null,
      input.top !== null ? `top ${input.top}` : null,
    ]
      .filter(Boolean)
      .join(", ")}): ${passed} through, ${moved.length - passed} not`
  )
  await tellMoved(ctx, drive, moved)
  return { through: passed, notThrough: moved.length - passed }
}

/* ---------- recorded rounds ---------- */

/**
 * Who cleared a recorded round, from a pasted list or CSV of admission numbers or emails. All
 * or nothing: an entry that isn't an applicant at this round refuses the whole list. The round's
 * other applicants are turned down, or left at the round.
 */
export async function importRound(
  slug: string,
  user: User,
  driveId: string,
  roundId: string,
  input: z.infer<typeof clearedListSchema>
) {
  const { ctx } = await office(slug, user, true)
  const drive = await driveIn(ctx, driveId)
  const { round, index } = roundOf(drive, roundId)
  const { keys } = readClearedList(input.text)
  if (keys.length === 0)
    throw new ApiError(
      400,
      "empty",
      "Paste the admission numbers or emails of those who cleared it."
    )
  const rows = await getDb()
    .select({
      application: placementApplications,
      email: users.email,
      admissionNo: studentRecords.admissionNo,
    })
    .from(placementApplications)
    .innerJoin(users, eq(users.id, placementApplications.studentId))
    .leftJoin(
      studentRecords,
      and(
        eq(studentRecords.orgId, ctx.org.id),
        eq(studentRecords.userId, placementApplications.studentId)
      )
    )
    .where(
      and(
        eq(placementApplications.driveId, drive.id),
        eq(placementApplications.status, "in_process"),
        eq(placementApplications.round, index)
      )
    )
  const byKey = new Map<string, Application>()
  for (const r of rows) {
    byKey.set(r.email.toLowerCase(), r.application)
    if (r.admissionNo) byKey.set(r.admissionNo.toLowerCase(), r.application)
  }
  const unknown = keys.filter((k) => !byKey.has(k))
  if (unknown.length)
    throw new ApiError(
      400,
      "unknown_applicants",
      `Not an applicant at ${round.name}: ${unknown.slice(0, 20).join(", ")}${unknown.length > 20 ? ` and ${unknown.length - 20} more` : ""}. Nothing was changed.`
    )
  const cleared = new Set(keys.map((k) => byKey.get(k)!.id))
  const moves: Move[] = []
  for (const { application: a } of rows) {
    const passed = cleared.has(a.id)
    if (!passed && input.others === "keep") continue
    const next = placementNext(a.status, passed ? "advance" : "reject", {
      round: a.round,
      rounds: drive.rounds.length,
    })
    if (next.ok)
      moves.push({
        application: a,
        to: next,
        result: { roundId, passed, score: null },
      })
  }
  const moved = await applyMoves(moves)
  const through = moved.filter((m) => m.result?.passed).length
  await writeAudit(
    ctx,
    "placement.round",
    `${drive.title}: ${round.name} from a list: ${through} cleared, ${moved.length - through} not`
  )
  await tellMoved(ctx, drive, moved)
  return { cleared: through, notCleared: moved.length - through }
}

/* ---------- offers ---------- */

/** Offers to selected applicants: the drive's package unless another is given. */
export async function makeOffers(
  slug: string,
  user: User,
  driveId: string,
  input: z.infer<typeof offerSchema>
) {
  const { ctx } = await office(slug, user, true)
  const drive = await driveIn(ctx, driveId)
  const apps = await applicationsOf(drive, input.studentIds)
  const ctc = drive.kind === "internship" ? null : (input.ctc ?? drive.ctc)
  const moves: Move[] = []
  for (const a of apps) {
    const next = placementNext(a.status, "offer", {
      round: a.round,
      rounds: drive.rounds.length,
    })
    if (next.ok)
      moves.push({
        application: a,
        to: next,
        offer: { ctc, offeredOn: input.offeredOn, note: input.note },
      })
  }
  const moved = await applyMoves(moves)
  if (moved.length)
    await writeAudit(
      ctx,
      "placement.offer",
      `${drive.title}: ${moved.length} ${moved.length === 1 ? "offer" : "offers"}${ctc === null ? "" : ` at ${lakh(ctc)}`}`
    )
  await tellMoved(ctx, drive, moved)
  return {
    offered: moved.length,
    skipped: input.studentIds.length - moved.length,
  }
}

async function decide(
  ctx: OrgContext,
  drive: Drive,
  studentId: string,
  decision: z.infer<typeof decisionSchema>["decision"],
  by: "student" | "office"
) {
  const [a] = await applicationsOf(drive, [studentId])
  if (!a) throw notFound("No application to this drive.")
  const next = placementNext(a.status, decision, {
    round: a.round,
    rounds: drive.rounds.length,
  })
  if (!next.ok)
    throw new ApiError(
      409,
      "no_offer",
      "There's no offer waiting for an answer."
    )
  const [moved] = await applyMoves([{ application: a, to: next }])
  if (!moved)
    throw new ApiError(
      409,
      "no_offer",
      "There's no offer waiting for an answer."
    )
  const [student] = await getDb()
    .select({ name: users.name, email: users.email })
    .from(users)
    .where(eq(users.id, studentId))
  const who = by === "student" ? "" : ` for ${student?.name ?? student?.email}`
  await writeAudit(
    ctx,
    "placement.offer",
    `${decision === "accept" ? "Accepted" : "Declined"} the offer from ${drive.title}${who}`
  )
  return { status: next.status }
}

/** A student accepts or declines their offer. */
export async function decideMyOffer(
  slug: string,
  user: User,
  driveId: string,
  input: z.infer<typeof decisionSchema>
) {
  const { ctx } = await placementContext(slug, user)
  if (ctx.membership?.status !== "active") throw notFound("Not found")
  const drive = await driveIn(ctx, driveId)
  return decide(ctx, drive, user.id, input.decision, "student")
}

/** The office records a student's answer to an offer. */
export async function recordDecision(
  slug: string,
  user: User,
  driveId: string,
  studentId: string,
  input: z.infer<typeof decisionSchema>
) {
  const { ctx } = await office(slug, user, true)
  if (!z.uuid().safeParse(studentId).success) throw notFound("Not found")
  const drive = await driveIn(ctx, driveId)
  return decide(ctx, drive, studentId, input.decision, "office")
}
