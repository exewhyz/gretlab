import { randomUUID } from "node:crypto"

import {
  contests,
  getDb,
  organizations,
  placementApplications,
  placementCompanies,
  placementDrives,
  sql,
  type PlacementRound,
  type User,
} from "@workspace/db"
import { readPlacementSettings } from "@workspace/judge"
import { after } from "next/server"
import { z } from "zod"

import {
  canFor,
  orgContext,
  writeAudit,
  type OrgContext,
} from "@/features/orgs/server"
import { byName } from "@/lib/by-name"
import { editedElsewhere, unchangedSince } from "@/lib/api/conflict"
import { ApiError, notFound } from "@/lib/api/route"

import {
  companySchema,
  driveSchema,
  driveStatusSchema,
  placementSettingsSchema,
} from "./schemas"
import { tellEligible } from "./opening"

/*
 * The placement cell's office side: companies, drives (who may apply, what they pay, their
 * rounds) and the offer policy. Only the placement office uses it (`placement.drives` to run,
 * `placement.view` to read, both organization-wide); recruiters get exports. Rules are in
 * packages/judge/src/placement.ts.
 */

const { and, asc, desc, eq, sql: raw } = { ...sql, sql: sql.sql }

/** An organization with the Placements module on. */
export async function placementContext(slug: string, user: User) {
  const ctx = await orgContext(slug, user)
  if (!ctx.modules.has("placement"))
    throw notFound("Placements aren't switched on here.")
  return {
    ctx,
    can: {
      drives: canFor(ctx, "placement.drives", []),
      view:
        canFor(ctx, "placement.drives", []) ||
        canFor(ctx, "placement.view", []),
    },
  }
}

const forbidden = () =>
  new ApiError(403, "forbidden", "Running placements isn't part of your role.")

async function office(slug: string, user: User, write: boolean) {
  const p = await placementContext(slug, user)
  if (write ? !p.can.drives : !p.can.view) throw forbidden()
  return p
}

const duplicate = (error: unknown) => {
  const e = error as { code?: string; cause?: { code?: string } }
  return (e.cause?.code ?? e.code) === "23505"
}

/* ---------- companies ---------- */

export async function listCompanies(slug: string, user: User) {
  const { ctx, can } = await office(slug, user, false)
  const rows = await getDb()
    .select({
      company: placementCompanies,
      drives: raw<number>`(select count(*)::int from ${placementDrives} d where d.company_id = ${placementCompanies.id})`,
    })
    .from(placementCompanies)
    .where(eq(placementCompanies.orgId, ctx.org.id))
  return {
    can,
    companies: rows
      .map((r) => ({ ...r.company, drives: r.drives }))
      .sort((a, b) => byName(a.name, b.name)),
  }
}

async function companyIn(ctx: OrgContext, id: string) {
  if (!z.uuid().safeParse(id).success) throw notFound("Company not found")
  const [row] = await getDb()
    .select()
    .from(placementCompanies)
    .where(
      and(
        eq(placementCompanies.id, id),
        eq(placementCompanies.orgId, ctx.org.id)
      )
    )
  if (!row) throw notFound("Company not found")
  return row
}

export async function saveCompany(
  slug: string,
  user: User,
  id: string | null,
  input: z.infer<typeof companySchema>
) {
  const { ctx } = await office(slug, user, true)
  try {
    if (id) {
      await companyIn(ctx, id)
      const [row] = await getDb()
        .update(placementCompanies)
        .set(input)
        .where(eq(placementCompanies.id, id))
        .returning()
      await writeAudit(
        ctx,
        "placement.company",
        `Changed the company ${input.name}`
      )
      return row!
    }
    const [row] = await getDb()
      .insert(placementCompanies)
      .values({ ...input, orgId: ctx.org.id })
      .returning()
    await writeAudit(
      ctx,
      "placement.company",
      `Added the company ${input.name}`
    )
    return row!
  } catch (error) {
    if (duplicate(error))
      throw new ApiError(
        409,
        "duplicate",
        "There's already a company by that name."
      )
    throw error
  }
}

export async function deleteCompany(slug: string, user: User, id: string) {
  const { ctx } = await office(slug, user, true)
  const company = await companyIn(ctx, id)
  const [used] = await getDb()
    .select({ id: placementDrives.id })
    .from(placementDrives)
    .where(eq(placementDrives.companyId, id))
    .limit(1)
  if (used)
    throw new ApiError(
      409,
      "in_use",
      "This company has drives; delete them first."
    )
  await getDb().delete(placementCompanies).where(eq(placementCompanies.id, id))
  await writeAudit(
    ctx,
    "placement.company",
    `Deleted the company ${company.name}`
  )
}

/* ---------- drives ---------- */

/** Manage › Placements › Drives. */
export async function listDrives(slug: string, user: User) {
  const { ctx, can } = await office(slug, user, false)
  const rows = await getDb()
    .select({
      drive: placementDrives,
      company: placementCompanies.name,
      applicants: raw<number>`(select count(*)::int from ${placementApplications} a where a.drive_id = ${placementDrives.id} and a.status <> 'withdrawn')`,
      offers: raw<number>`(select count(*)::int from ${placementApplications} a where a.drive_id = ${placementDrives.id} and a.status in ('offered', 'accepted'))`,
    })
    .from(placementDrives)
    .innerJoin(
      placementCompanies,
      eq(placementCompanies.id, placementDrives.companyId)
    )
    .where(eq(placementDrives.orgId, ctx.org.id))
    .orderBy(desc(placementDrives.opensAt))
  return {
    can,
    drives: rows.map((r) => ({
      id: r.drive.id,
      title: r.drive.title,
      company: r.company,
      kind: r.drive.kind,
      ctc: r.drive.ctc,
      stipend: r.drive.stipend,
      opensAt: r.drive.opensAt,
      closesAt: r.drive.closesAt,
      status: r.drive.status,
      rounds: r.drive.rounds.length,
      applicants: r.applicants,
      offers: r.offers,
    })),
  }
}

export async function driveIn(ctx: OrgContext, id: string) {
  if (!z.uuid().safeParse(id).success) throw notFound("Drive not found")
  const [row] = await getDb()
    .select()
    .from(placementDrives)
    .where(
      and(eq(placementDrives.id, id), eq(placementDrives.orgId, ctx.org.id))
    )
  if (!row) throw notFound("Drive not found")
  return row
}

/** One drive for the office: its fields, and what the editor picks from. */
export async function getDrive(slug: string, user: User, id: string) {
  const { ctx, can } = await office(slug, user, false)
  const drive = id === "new" ? null : await driveIn(ctx, id)
  const companies = await getDb()
    .select({ id: placementCompanies.id, name: placementCompanies.name })
    .from(placementCompanies)
    .where(eq(placementCompanies.orgId, ctx.org.id))
    .orderBy(asc(placementCompanies.name))
  return {
    can,
    drive,
    companies,
    groups: ctx.groups.map((g) => ({
      id: g.id,
      name: g.name,
      parentId: g.parentId,
    })),
    levels: ctx.org.groupLevels,
  }
}

/** Keeps each round's id (and its contest) across saves; a new round gets an id. */
function withIds(
  next: z.infer<typeof driveSchema>["rounds"],
  before: PlacementRound[]
): PlacementRound[] {
  return next.map((r) => {
    const old = r.id ? before.find((b) => b.id === r.id) : undefined
    return {
      id: old?.id ?? randomUUID().slice(0, 8),
      name: r.name,
      kind: r.kind,
      contestId: r.kind === "contest" ? (old?.contestId ?? null) : null,
      minScore: r.kind === "contest" ? r.minScore : null,
      top: r.kind === "contest" ? r.top : null,
    }
  })
}

export async function saveDrive(
  slug: string,
  user: User,
  id: string | null,
  input: z.infer<typeof driveSchema>
) {
  const { ctx } = await office(slug, user, true)
  const company = await companyIn(ctx, input.companyId)
  const known = new Set(ctx.groups.map((g) => g.id))
  if (input.audience.some((g) => !known.has(g)))
    throw new ApiError(
      400,
      "bad_audience",
      "Choose classes of this organization."
    )
  const { expectedUpdatedAt, rounds, opensAt, closesAt, ...fields } = input
  const db = getDb()
  if (id) {
    const before = await driveIn(ctx, id)
    if (before.status === "completed")
      throw new ApiError(
        409,
        "completed",
        "A completed drive can't be changed."
      )
    // Rounds students are in can't be taken away: an application is in round `round`.
    const [deepest] = await db
      .select({
        n: raw<number>`coalesce(max(${placementApplications.round}), -1)::int`,
      })
      .from(placementApplications)
      .where(eq(placementApplications.driveId, id))
    if (
      (deepest?.n ?? -1) >= rounds.length &&
      rounds.length < before.rounds.length
    )
      throw new ApiError(
        409,
        "rounds_in_use",
        "Students are already in a round this would remove."
      )
    const [row] = await db
      .update(placementDrives)
      .set({
        ...fields,
        rounds: withIds(rounds, before.rounds),
        opensAt: new Date(opensAt),
        closesAt: new Date(closesAt),
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(placementDrives.id, id),
          unchangedSince(
            placementDrives.updatedAt,
            expectedUpdatedAt ? new Date(expectedUpdatedAt) : undefined
          )
        )
      )
      .returning()
    if (!row) throw editedElsewhere()
    await writeAudit(
      ctx,
      "placement.drive",
      `Changed the drive ${row.title} (${company.name})`
    )
    return row
  }
  const [row] = await db
    .insert(placementDrives)
    .values({
      ...fields,
      orgId: ctx.org.id,
      rounds: withIds(rounds, []),
      opensAt: new Date(opensAt),
      closesAt: new Date(closesAt),
      createdBy: user.id,
    })
    .returning()
  await writeAudit(
    ctx,
    "placement.drive",
    `Added the drive ${row!.title} (${company.name})`
  )
  return row!
}

export async function setDriveStatus(
  slug: string,
  user: User,
  id: string,
  input: z.infer<typeof driveStatusSchema>
) {
  const { ctx } = await office(slug, user, true)
  const drive = await driveIn(ctx, id)
  if (drive.status === input.status) return drive
  if (drive.status === "completed")
    throw new ApiError(409, "completed", "A completed drive can't be reopened.")
  const [row] = await getDb()
    .update(placementDrives)
    .set({ status: input.status, updatedAt: new Date() })
    .where(eq(placementDrives.id, id))
    .returning()
  await writeAudit(
    ctx,
    "placement.drive",
    `${drive.title}: ${drive.status} → ${input.status}`
  )
  // The first time a drive opens, the students eligible for it are told.
  if (drive.status === "draft" && input.status === "open") {
    const run = () => tellEligible(ctx, row!)
    try {
      after(run)
    } catch {
      void run()
    }
  }
  return row!
}

/** Deletes a drive nobody has applied to (a protected action). */
export async function deleteDrive(slug: string, user: User, id: string) {
  const { ctx } = await office(slug, user, true)
  const drive = await driveIn(ctx, id)
  const [applied] = await getDb()
    .select({ id: placementApplications.id })
    .from(placementApplications)
    .where(eq(placementApplications.driveId, id))
    .limit(1)
  if (applied)
    throw new ApiError(
      409,
      "has_applicants",
      "Students have applied to this drive; close it instead."
    )
  // Its contests stay, no longer tied to the drive.
  await getDb()
    .update(contests)
    .set({ placementDriveId: null, placementRoundId: null })
    .where(eq(contests.placementDriveId, id))
  await getDb().delete(placementDrives).where(eq(placementDrives.id, id))
  await writeAudit(ctx, "placement.drive", `Deleted the drive ${drive.title}`)
}

/* ---------- settings ---------- */

export async function placementSettings(slug: string, user: User) {
  const { ctx, can } = await office(slug, user, false)
  return { can, settings: readPlacementSettings(ctx.org.moduleSettings) }
}

export async function savePlacementSettings(
  slug: string,
  user: User,
  input: z.infer<typeof placementSettingsSchema>
) {
  const { ctx } = await office(slug, user, true)
  const before = readPlacementSettings(ctx.org.moduleSettings)
  await getDb()
    .update(organizations)
    .set({
      moduleSettings: { ...(ctx.org.moduleSettings ?? {}), placement: input },
    })
    .where(eq(organizations.id, ctx.org.id))
  await writeAudit(ctx, "placement.settings", "Changed the offer policy", {
    changes: [
      ...(before.mode !== input.mode
        ? [
            {
              field: "Offers",
              from:
                before.mode === "one" ? "One, then dream drives" : "Unlimited",
              to: input.mode === "one" ? "One, then dream drives" : "Unlimited",
            },
          ]
        : []),
      ...(before.dreamMultiple !== input.dreamMultiple
        ? [
            {
              field: "Dream drive pays at least",
              from: `${before.dreamMultiple}×`,
              to: `${input.dreamMultiple}×`,
            },
          ]
        : []),
    ],
  })
  return { settings: input }
}
