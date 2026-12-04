import { feeDues, getDb, sql } from "@workspace/db"

import { today } from "@/features/catalog/server"
import { enqueue, kickJobs } from "@/features/jobs/server"
import { reportError } from "@/lib/report-error"

import {
  feeBase,
  feeStudentsAfter,
  ledgersOf,
  LEDGER_BATCH,
  type FeeBase,
} from "./batch"

/*
 * The kept dues table (the owner's decision, 4 December 2026): each student's dues on each plan
 * that reaches them, so the Dues report pages, sorts and totals in SQL at any size. A background
 * job (`fees.dues`) refreshes everyone every night and when a plan changes; one student's rows
 * are refreshed straight away when they pay, get a concession or a receipt is cancelled.
 */

const { sql: raw } = { sql: sql.sql }

/** Replaces some students' dues rows with what their ledgers say now. */
export async function refreshDues(
  base: FeeBase,
  day: string,
  studentIds: string[]
) {
  if (studentIds.length === 0) return
  const ledgers = await ledgersOf(base, day, studentIds)
  const rows = ledgers
    .filter((l) => l.ledger.balance > 0)
    .map((l) => ({
      orgId: base.scope.org.id,
      studentId: l.studentId,
      planId: l.planId,
      owed: l.ledger.balance,
      overdue: l.ledger.overdue,
      daysLate: Math.max(0, ...l.ledger.instalments.map((i) => i.daysOverdue)),
    }))
  await getDb().transaction(async (tx) => {
    // One refresh at a time per organization: a nightly job, a plan change's and a payment's can
    // overlap, and each replaces rows the others touch.
    await tx.execute(
      raw`select pg_advisory_xact_lock(hashtext(${`fee_dues:${base.scope.org.id}`}))`
    )
    await tx
      .delete(feeDues)
      .where(
        sql.and(
          sql.eq(feeDues.orgId, base.scope.org.id),
          sql.inArray(feeDues.studentId, studentIds)
        )
      )
    for (let i = 0; i < rows.length; i += 2000)
      await tx.insert(feeDues).values(rows.slice(i, i + 2000))
  })
}

/** One step of the nightly refresh: the next batch of students after `after`. */
export async function refreshDuesPart(
  orgId: string,
  after: string | null,
  started: string | null
) {
  // When the refresh began, by the database's clock (the one computed_at is stamped by).
  const startedAt =
    started ??
    (await getDb().execute<{ now: string }>(raw`select now()::text as now`))[0]!
      .now
  const [base, day] = await Promise.all([feeBase(orgId), today()])
  const ids = await feeStudentsAfter(orgId, after)
  await refreshDues(base, day, ids)
  const done = ids.length < LEDGER_BATCH
  // At the end, rows for anyone fees no longer reach (they left) go.
  if (done)
    await getDb().execute(raw`
      delete from fee_dues where org_id = ${orgId} and computed_at < ${startedAt}::timestamptz`)
  return { seen: ids.length, next: ids.at(-1) ?? after, done, startedAt }
}

/** One student's dues, after a payment, concession or cancelled receipt. Never throws. */
export async function refreshStudentDues(orgId: string, studentId: string) {
  try {
    const [base, day] = await Promise.all([feeBase(orgId), today()])
    await refreshDues(base, day, [studentId])
  } catch (error) {
    reportError(error, { where: "fee dues" })
  }
}

/** Queues a refresh of everyone's dues (a plan changed, or someone asked); runs after answering. */
export async function queueDuesRefresh(orgId: string, userId: string | null) {
  const id = await enqueue(getDb(), {
    kind: "fees.dues",
    orgId,
    userId,
    input: {},
  })
  kickJobs()
  return id
}

/** The nightly refresh: every organization with fee plans and Fees on, once a day. */
export async function queueNightlyDues() {
  const orgs = await getDb().execute<{ org_id: string }>(raw`
    select distinct p.org_id from fee_plans p
    join organizations o on o.id = p.org_id and o.active
    where not exists (
      select 1 from jobs j where j.kind = 'fees.dues' and j.org_id = p.org_id
        and j.created_at > now() - interval '20 hours')`)
  for (const { org_id } of orgs)
    await enqueue(getDb(), {
      kind: "fees.dues",
      orgId: org_id,
      userId: null,
      input: {},
    })
  return orgs.length
}
