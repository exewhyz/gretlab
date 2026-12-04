import {
  feeConcessions,
  feeHeads,
  feePayments,
  feePlans,
  getDb,
  groupMembers,
  hostelResidents,
  orgGroups,
  orgMembers,
  sql,
  transportRiders,
} from "@workspace/db"
import { feeLedger } from "@workspace/judge"

import type { FeeScope } from "./ledger"

const { and, eq, inArray, sql: raw } = { ...sql, sql: sql.sql }

/** Those groups and every group above them. */
export function withAncestors(
  ctx: Pick<FeeScope, "groups">,
  groupIds: string[]
) {
  const parent = new Map(ctx.groups.map((g) => [g.id, g.parentId]))
  const all = new Set<string>()
  for (const g of groupIds) {
    let at: string | null | undefined = g
    while (at && !all.has(at)) {
      all.add(at)
      at = parent.get(at)
    }
  }
  return all
}

/** How many students' ledgers are worked out at once. */
export const LEDGER_BATCH = 2000

/** What every student's ledgers share: the organization's groups, plans and heads. */
export async function feeBase(orgId: string) {
  const db = getDb()
  const [groups, plans, heads] = await Promise.all([
    db
      .select({ id: orgGroups.id, parentId: orgGroups.parentId })
      .from(orgGroups)
      .where(eq(orgGroups.orgId, orgId)),
    db.select().from(feePlans).where(eq(feePlans.orgId, orgId)),
    db.select().from(feeHeads).where(eq(feeHeads.orgId, orgId)),
  ])
  return {
    scope: { org: { id: orgId }, groups } satisfies FeeScope,
    plans,
    heads: heads.map((h) => ({
      id: h.id,
      name: h.name,
      gstRate: h.gstRate,
      appliesTo: h.appliesTo,
    })),
  }
}

export type FeeBase = Awaited<ReturnType<typeof feeBase>>

/**
 * The next students fees could reach, in id order after `after`: active members seated in one
 * of the organization's groups, and anyone who has paid here.
 */
export async function feeStudentsAfter(
  orgId: string,
  after: string | null,
  limit = LEDGER_BATCH
) {
  const rows = await getDb().execute<{ id: string }>(raw`
    select id::text from (
      select gm.user_id as id from group_members gm
      join org_groups g on g.id = gm.group_id and g.org_id = ${orgId}
      join org_members m on m.org_id = g.org_id and m.user_id = gm.user_id and m.status = 'active'
      union
      select p.student_id from fee_payments p where p.org_id = ${orgId}
    ) s
    where ${after === null ? raw`true` : raw`s.id > ${after}::uuid`}
    order by s.id limit ${limit}`)
  return rows.map((r) => r.id)
}

/**
 * Some students' ledgers, for every plan that reaches them: a plan reaches a student when it
 * names their group or one above it, or when they've paid on it. A few queries for the batch.
 */
export async function ledgersOf(
  base: FeeBase,
  today: string,
  studentIds: string[]
) {
  if (studentIds.length === 0) return []
  const db = getDb()
  const orgId = base.scope.org.id
  const ids = studentIds
  const [concessions, payments, seats, hostel, bus] = await Promise.all([
    db
      .select()
      .from(feeConcessions)
      .where(
        and(
          eq(feeConcessions.orgId, orgId),
          sql.inArray(feeConcessions.studentId, ids)
        )
      ),
    db
      .select({
        planId: feePayments.planId,
        studentId: feePayments.studentId,
        status: feePayments.status,
        paidAt: feePayments.paidAt,
        allocation: feePayments.allocation,
      })
      .from(feePayments)
      .where(
        and(
          eq(feePayments.orgId, orgId),
          sql.inArray(feePayments.studentId, ids),
          inArray(feePayments.status, ["paid", "cancelled"])
        )
      ),
    db
      .select({ userId: groupMembers.userId, groupId: groupMembers.groupId })
      .from(groupMembers)
      .innerJoin(orgGroups, eq(orgGroups.id, groupMembers.groupId))
      .innerJoin(
        orgMembers,
        and(
          eq(orgMembers.orgId, orgGroups.orgId),
          eq(orgMembers.userId, groupMembers.userId)
        )
      )
      .where(
        and(
          eq(orgGroups.orgId, orgId),
          eq(orgMembers.status, "active"),
          sql.inArray(groupMembers.userId, ids)
        )
      ),
    db
      .select({ id: hostelResidents.userId })
      .from(hostelResidents)
      .where(
        and(
          eq(hostelResidents.orgId, orgId),
          sql.inArray(hostelResidents.userId, ids)
        )
      ),
    db
      .select({ id: transportRiders.userId })
      .from(transportRiders)
      .where(
        and(
          eq(transportRiders.orgId, orgId),
          sql.inArray(transportRiders.userId, ids)
        )
      ),
  ])
  const seatsOf = new Map<string, string[]>()
  for (const s of seats)
    seatsOf.set(s.userId, [...(seatsOf.get(s.userId) ?? []), s.groupId])
  const hostelIds = new Set(hostel.map((h) => h.id))
  const busIds = new Set(bus.map((b) => b.id))
  const paidOn = new Map<string, typeof payments>()
  for (const p of payments) {
    const key = `${p.planId}:${p.studentId}`
    paidOn.set(key, [...(paidOn.get(key) ?? []), p])
  }
  const out: {
    studentId: string
    planId: string
    planName: string
    ledger: ReturnType<typeof feeLedger>
  }[] = []
  for (const studentId of ids) {
    const reach = withAncestors(base.scope, seatsOf.get(studentId) ?? [])
    for (const plan of base.plans) {
      const theirs = paidOn.get(`${plan.id}:${studentId}`) ?? []
      if (!plan.audience.some((g) => reach.has(g)) && theirs.length === 0)
        continue
      out.push({
        studentId,
        planId: plan.id,
        planName: plan.name,
        ledger: feeLedger({
          heads: base.heads,
          instalments: plan.instalments,
          concessions: concessions.filter(
            (c) => c.planId === plan.id && c.studentId === studentId
          ),
          payments: theirs.map((p) => ({
            status: p.status as "paid" | "cancelled",
            paidOn: p.paidAt ? p.paidAt.toISOString().slice(0, 10) : null,
            allocation: p.allocation,
          })),
          facts: {
            hostel: hostelIds.has(studentId),
            transport: busIds.has(studentId),
          },
          today,
        }),
      })
    }
  }
  return out
}

/** Every student's ledgers, a batch at a time (reminders): never the whole organization at once. */
export async function forEachLedgerBatch(
  orgId: string,
  today: string,
  work: (ledgers: Awaited<ReturnType<typeof ledgersOf>>) => Promise<void>
) {
  const base = await feeBase(orgId)
  if (base.plans.length === 0) return
  let after: string | null = null
  for (;;) {
    const ids = await feeStudentsAfter(orgId, after)
    if (ids.length === 0) return
    await work(await ledgersOf(base, today, ids))
    if (ids.length < LEDGER_BATCH) return
    after = ids[ids.length - 1]!
  }
}
