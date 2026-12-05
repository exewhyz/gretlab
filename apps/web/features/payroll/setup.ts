import {
  getDb,
  organizations,
  orgMembers,
  salaryStructures,
  sql,
  staffPay,
  users,
  type User,
} from "@workspace/db"
import { componentAmounts, type SalaryComponent } from "@workspace/judge"
import { z } from "zod"

import {
  canFor,
  orgContext,
  writeAudit,
  type OrgContext,
} from "@/features/orgs/server"
import { ApiError, notFound } from "@/lib/api/route"
import { likeTerm, paged, type PageQuery } from "@/lib/api/paging"
import { seal, unseal } from "@/lib/sealed"

import type {
  payrollSettingsSchema,
  staffPaySchema,
  structureSchema,
} from "./schemas"

/*
 * Payroll's setup (the owner's decisions, 3 December 2026): the organization's settings (its
 * state for professional tax, PF on capped or full wages, the pay day, the account the bank file
 * pays from), salary structures, and each staff member's pay. PAN, account, UAN, ESI number and
 * the debit account are sealed (purpose "payroll") and shown only as their last four characters;
 * changes are logged as changed, never with amounts or numbers.
 */

const { and, asc, eq, sql: raw } = { ...sql, sql: sql.sql }
export const SEAL = "payroll"

export interface PayrollSettings {
  state: string
  pfBasis: "ceiling" | "full"
  payDay: number
  /** Sealed. */
  debitAccount: string
  /** The employer's TAN and PAN, for Form 16 and the 24Q data. */
  tan: string
  employerPan: string
  /** Statutory bonus: off unless the Payment of Bonus Act covers the organization. */
  bonusEnabled: boolean
  bonusPercent: number
}

export function readPayrollSettings(moduleSettings: unknown): PayrollSettings {
  const p = (moduleSettings as { payroll?: Partial<PayrollSettings> } | null)
    ?.payroll
  return {
    state: typeof p?.state === "string" ? p.state : "",
    pfBasis: p?.pfBasis === "full" ? "full" : "ceiling",
    payDay: typeof p?.payDay === "number" ? p.payDay : 1,
    debitAccount: typeof p?.debitAccount === "string" ? p.debitAccount : "",
    tan: typeof p?.tan === "string" ? p.tan : "",
    employerPan: typeof p?.employerPan === "string" ? p.employerPan : "",
    bonusEnabled: p?.bonusEnabled === true,
    bonusPercent: typeof p?.bonusPercent === "number" ? p.bonusPercent : 8.33,
  }
}

/** The last four characters of a sealed value, for showing that it's there. */
const lastFour = (sealed: string | null | undefined) => {
  const v = unseal(SEAL, sealed)
  return v ? `••••${v.slice(-4)}` : ""
}

/** An organization with Payroll on, and what this person may do there. */
export async function payrollContext(slug: string, user: User) {
  const ctx = await orgContext(slug, user)
  if (!ctx.modules.has("payroll"))
    throw notFound("Payroll isn't switched on here.")
  const prepare = canFor(ctx, "payroll.prepare", [])
  const approve = canFor(ctx, "payroll.approve", [])
  return {
    ctx,
    can: {
      prepare,
      approve,
      view: prepare || approve || canFor(ctx, "payroll.view", []),
    },
  }
}

export async function payrollDesk(slug: string, user: User, write: boolean) {
  const r = await payrollContext(slug, user)
  if (!(write ? r.can.prepare : r.can.view))
    throw new ApiError(403, "forbidden", "Payroll isn't part of your role.")
  return r
}

/** Staff: active members holding a role that grants something (as Staff attendance counts them). */
export function staffWhere(ctx: OrgContext) {
  return raw`exists (select 1 from role_assignments ra join org_roles r on r.id = ra.role_id
      where ra.org_id = ${ctx.org.id} and ra.user_id = ${users.id}
        and (coalesce(r.system_key, '') in ('owner', 'admin', 'teacher')
          or (r.system_key is null and jsonb_array_length(r.permissions) > 0)))
    and exists (select 1 from ${orgMembers} m where m.org_id = ${ctx.org.id}
      and m.user_id = ${users.id} and m.status = 'active')`
}

/* ---------- settings ---------- */

export async function payrollSettings(slug: string, user: User) {
  const { ctx, can } = await payrollDesk(slug, user, false)
  const s = readPayrollSettings(ctx.org.moduleSettings)
  return { can, settings: { ...s, debitAccount: lastFour(s.debitAccount) } }
}

export async function savePayrollSettings(
  slug: string,
  user: User,
  input: z.infer<typeof payrollSettingsSchema>
) {
  const { ctx } = await payrollDesk(slug, user, true)
  const before = readPayrollSettings(ctx.org.moduleSettings)
  const next: PayrollSettings = {
    state: input.state,
    pfBasis: input.pfBasis,
    payDay: input.payDay,
    debitAccount: input.debitAccount
      ? seal(SEAL, input.debitAccount)
      : before.debitAccount,
    tan: input.tan,
    employerPan: input.employerPan,
    bonusEnabled: input.bonusEnabled,
    bonusPercent: input.bonusPercent,
  }
  await getDb()
    .update(organizations)
    .set({
      moduleSettings: { ...(ctx.org.moduleSettings ?? {}), payroll: next },
    })
    .where(eq(organizations.id, ctx.org.id))
  await writeAudit(ctx, "payroll.settings", "Changed the payroll settings", {
    changes: [
      ...(before.state !== next.state
        ? [{ field: "State", from: before.state || "—", to: next.state || "—" }]
        : []),
      ...(before.pfBasis !== next.pfBasis
        ? [{ field: "PF on", from: before.pfBasis, to: next.pfBasis }]
        : []),
      ...(before.payDay !== next.payDay
        ? [
            {
              field: "Pay day",
              from: String(before.payDay),
              to: String(next.payDay),
            },
          ]
        : []),
      ...(input.debitAccount
        ? [{ field: "Account paid from", from: "—", to: "changed" }]
        : []),
      ...(before.tan !== next.tan
        ? [{ field: "TAN", from: before.tan || "—", to: next.tan || "—" }]
        : []),
      ...(before.bonusEnabled !== next.bonusEnabled ||
      before.bonusPercent !== next.bonusPercent
        ? [
            {
              field: "Statutory bonus",
              from: before.bonusEnabled ? `${before.bonusPercent}%` : "off",
              to: next.bonusEnabled ? `${next.bonusPercent}%` : "off",
            },
          ]
        : []),
      ...(before.employerPan !== next.employerPan
        ? [
            {
              field: "Employer's PAN",
              from: before.employerPan || "—",
              to: next.employerPan || "—",
            },
          ]
        : []),
    ],
  })
  return payrollSettings(slug, user)
}

/* ---------- structures ---------- */

export async function listStructures(slug: string, user: User) {
  const { ctx, can } = await payrollDesk(slug, user, false)
  const rows = await getDb()
    .select({
      structure: salaryStructures,
      staff: raw<number>`(select count(*)::int from ${staffPay} p where p.structure_id = ${salaryStructures.id})`,
    })
    .from(salaryStructures)
    .where(eq(salaryStructures.orgId, ctx.org.id))
    .orderBy(asc(salaryStructures.name))
  return {
    can,
    structures: rows.map((r) => ({
      ...r.structure,
      components: r.structure.components as unknown as SalaryComponent[],
      staff: r.staff,
    })),
  }
}

async function structureIn(ctx: OrgContext, id: string) {
  if (!z.uuid().safeParse(id).success) throw notFound("Structure not found")
  const [row] = await getDb()
    .select()
    .from(salaryStructures)
    .where(
      and(eq(salaryStructures.id, id), eq(salaryStructures.orgId, ctx.org.id))
    )
  if (!row) throw notFound("Structure not found")
  return row
}

export async function saveStructure(
  slug: string,
  user: User,
  id: string | null,
  input: z.infer<typeof structureSchema>
) {
  const { ctx } = await payrollDesk(slug, user, true)
  const components = input.components as unknown as Record<string, unknown>[]
  const [row] = id
    ? await getDb()
        .update(salaryStructures)
        .set({ name: input.name, components, updatedAt: new Date() })
        .where(and(eq(salaryStructures.id, (await structureIn(ctx, id)).id)))
        .returning()
    : await getDb()
        .insert(salaryStructures)
        .values({ orgId: ctx.org.id, name: input.name, components })
        .returning()
  await writeAudit(
    ctx,
    "payroll.structure",
    `${id ? "Changed" : "Added"} the salary structure ${input.name}`
  )
  return row!
}

export async function deleteStructure(slug: string, user: User, id: string) {
  const { ctx } = await payrollDesk(slug, user, true)
  const row = await structureIn(ctx, id)
  const [used] = await getDb()
    .select({ userId: staffPay.userId })
    .from(staffPay)
    .where(eq(staffPay.structureId, row.id))
    .limit(1)
  if (used)
    throw new ApiError(
      409,
      "in_use",
      "Staff are paid by this structure; move them first."
    )
  await getDb().delete(salaryStructures).where(eq(salaryStructures.id, row.id))
  await writeAudit(
    ctx,
    "payroll.structure",
    `Deleted the salary structure ${row.name}`
  )
  return { ok: true }
}

/* ---------- staff pay ---------- */

/** Staff, 50 a page (searched in SQL), each with their pay: monthly gross and what's on file. */
export async function listStaffPay(slug: string, user: User, query: PageQuery) {
  const { ctx, can } = await payrollDesk(slug, user, false)
  const db = getDb()
  const where = and(
    staffWhere(ctx),
    query.q
      ? raw`(${users.name} ilike ${likeTerm(query.q)} or ${users.email} ilike ${likeTerm(query.q)})`
      : undefined
  )
  const [page, structures] = await Promise.all([
    paged({
      page: query.page ?? 1,
      perPage: 50,
      count: async () =>
        (
          await db
            .select({ n: raw<number>`count(*)::int` })
            .from(users)
            .where(where)
        )[0]!.n,
      rows: (limit, offset) =>
        db
          .select({
            user: { id: users.id, name: users.name, email: users.email },
            pay: staffPay,
          })
          .from(users)
          .leftJoin(
            staffPay,
            and(eq(staffPay.userId, users.id), eq(staffPay.orgId, ctx.org.id))
          )
          .where(where)
          .orderBy(asc(users.name), asc(users.email))
          .limit(limit)
          .offset(offset),
    }),
    db
      .select({
        id: salaryStructures.id,
        name: salaryStructures.name,
        components: salaryStructures.components,
      })
      .from(salaryStructures)
      .where(eq(salaryStructures.orgId, ctx.org.id)),
  ])
  return {
    ...page,
    can,
    items: page.items.map(({ user: u, pay }) => {
      const structure = pay
        ? structures.find((s) => s.id === pay.structureId)
        : undefined
      const parts = structure
        ? componentAmounts(
            structure.components as unknown as SalaryComponent[],
            pay!.amounts
          )
        : {}
      const gross = structure
        ? (structure.components as unknown as SalaryComponent[])
            .filter((c) => c.type === "earning")
            .reduce((s, c) => s + (parts[c.key] ?? 0), 0)
        : null
      return {
        id: u.id,
        name: u.name ?? u.email,
        email: u.email,
        pay: pay && {
          structureId: pay.structureId,
          structure: structure?.name ?? "",
          amounts: pay.amounts,
          regime: pay.regime,
          declared: pay.declared,
          gender: pay.gender,
          ifsc: pay.ifsc,
          fromDate: pay.fromDate,
          active: pay.active,
          pan: lastFour(pay.pan),
          account: lastFour(pay.account),
          uan: lastFour(pay.uan),
          esiNumber: lastFour(pay.esiNumber),
          prior: pay.priorFy
            ? { fy: pay.priorFy, taxable: pay.priorTaxable, tds: pay.priorTds }
            : null,
          gross,
        },
      }
    }),
  }
}

/** Sets a staff member's pay. Sealed details are kept unless new ones are given. */
export async function saveStaffPay(
  slug: string,
  user: User,
  staffId: string,
  input: z.infer<typeof staffPaySchema>
) {
  const { ctx } = await payrollDesk(slug, user, true)
  if (!z.uuid().safeParse(staffId).success) throw notFound("Not found")
  const db = getDb()
  const [person] = await db
    .select({ id: users.id, name: users.name, email: users.email })
    .from(users)
    .where(and(eq(users.id, staffId), staffWhere(ctx)))
  if (!person) throw notFound("Not one of the staff here.")
  const structure = await structureIn(ctx, input.structureId)
  // Only the structure's fixed components take amounts.
  const fixed = (structure.components as unknown as SalaryComponent[])
    .filter((c) => c.calc === "fixed")
    .map((c) => c.key)
  const amounts = Object.fromEntries(
    fixed.map((k) => [k, input.amounts[k] ?? 0])
  )
  const [before] = await db
    .select()
    .from(staffPay)
    .where(and(eq(staffPay.orgId, ctx.org.id), eq(staffPay.userId, staffId)))
  const sealedOr = (v: string, old: string | null | undefined) =>
    v ? seal(SEAL, v.toUpperCase()) : (old ?? null)
  const values = {
    structureId: structure.id,
    amounts,
    regime: input.regime,
    declared: input.regime === "old" ? input.declared : 0,
    gender: input.gender,
    pan: sealedOr(input.pan, before?.pan),
    account: sealedOr(input.account, before?.account),
    ifsc: input.ifsc,
    uan: sealedOr(input.uan, before?.uan),
    esiNumber: sealedOr(input.esiNumber, before?.esiNumber),
    fromDate: input.fromDate,
    active: input.active,
    priorFy: input.priorFy,
    priorTaxable: input.priorFy ? input.priorTaxable : 0,
    priorTds: input.priorFy ? input.priorTds : 0,
    updatedAt: new Date(),
  }
  await db
    .insert(staffPay)
    .values({ orgId: ctx.org.id, userId: staffId, ...values })
    .onConflictDoUpdate({
      target: [staffPay.orgId, staffPay.userId],
      set: values,
    })
  await writeAudit(
    ctx,
    "payroll.pay",
    `${before ? "Changed" : "Set"} ${person.name ?? person.email}'s pay (${structure.name})`,
    {
      changes: [
        { field: "Pay", from: before ? "—" : "none", to: "changed" },
        ...(input.pan || input.account || input.uan || input.esiNumber
          ? [{ field: "Sealed details", from: "—", to: "changed" }]
          : []),
        ...(input.priorFy !== (before?.priorFy ?? "") ||
        input.priorTaxable !== (before?.priorTaxable ?? 0) ||
        input.priorTds !== (before?.priorTds ?? 0)
          ? [
              {
                field: "Pay earlier in the year",
                from: before?.priorFy || "—",
                to: input.priorFy ? `${input.priorFy}, changed` : "none",
              },
            ]
          : []),
      ],
    }
  )
  return { ok: true }
}
