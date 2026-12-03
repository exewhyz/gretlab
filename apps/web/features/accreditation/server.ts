import {
  academicYears,
  accreditationPrograms,
  getDb,
  organizations,
  programIntakes,
  sql,
  type User,
} from "@workspace/db"
import { INDIAN_STATES, readAccreditationSettings } from "@workspace/judge"
import { z } from "zod"

import { pathName } from "@/features/campus/people"
import {
  canFor,
  orgContext,
  writeAudit,
  type OrgContext,
} from "@/features/orgs/server"
import { ApiError, notFound } from "@/lib/api/route"
import { byName } from "@/lib/by-name"

import {
  LEVEL_LABEL,
  type accreditationSettingsSchema,
  type intakeSchema,
  type programSchema,
} from "./schemas"

/*
 * NIRF and NAAC data (the owner's decisions, 3 December 2026; packages/judge/src/accreditation.ts
 * for the rules). This part: the module, who may use it, and the programs the IQAC counts (a
 * group, its level and duration) with each year's sanctioned intake. The tables are in
 * ./figures.ts.
 */

const { and, asc, eq } = sql

/** An organization with the Accreditation module on, and what this person may do there. */
export async function accreditationContext(slug: string, user: User) {
  const ctx = await orgContext(slug, user)
  if (!ctx.modules.has("accreditation"))
    throw notFound("Accreditation isn't switched on here.")
  const programs = canFor(ctx, "accreditation.programs", [])
  const view = programs || canFor(ctx, "accreditation.view", [])
  if (!view)
    throw new ApiError(
      403,
      "forbidden",
      "NIRF and NAAC data isn't part of your role."
    )
  return { ctx, can: { view, programs } }
}

async function editor(slug: string, user: User) {
  const a = await accreditationContext(slug, user)
  if (!a.can.programs)
    throw new ApiError(
      403,
      "forbidden",
      "Setting programs and intakes isn't part of your role."
    )
  return a.ctx
}

/** The organization's academic years, newest first. */
export async function yearsOf(ctx: OrgContext) {
  return getDb()
    .select({
      id: academicYears.id,
      name: academicYears.name,
      startsOn: academicYears.startsOn,
      endsOn: academicYears.endsOn,
      isCurrent: academicYears.isCurrent,
    })
    .from(academicYears)
    .where(eq(academicYears.orgId, ctx.org.id))
    .orderBy(sql.desc(academicYears.startsOn))
}

/** The programs, each with its sanctioned intake per year, and the groups that could be one. */
export async function listPrograms(slug: string, user: User) {
  const { ctx, can } = await accreditationContext(slug, user)
  const db = getDb()
  const [programs, intakes, years] = await Promise.all([
    db
      .select()
      .from(accreditationPrograms)
      .where(eq(accreditationPrograms.orgId, ctx.org.id)),
    db
      .select({
        groupId: programIntakes.groupId,
        yearId: programIntakes.yearId,
        sanctioned: programIntakes.sanctioned,
      })
      .from(programIntakes)
      .innerJoin(
        accreditationPrograms,
        eq(accreditationPrograms.groupId, programIntakes.groupId)
      )
      .where(eq(accreditationPrograms.orgId, ctx.org.id)),
    yearsOf(ctx),
  ])
  return {
    can,
    years,
    programs: programs
      .map((p) => ({
        groupId: p.groupId,
        name: pathName(ctx, p.groupId),
        level: p.level,
        levelLabel: LEVEL_LABEL[p.level],
        durationYears: p.durationYears,
        intakes: Object.fromEntries(
          intakes
            .filter((i) => i.groupId === p.groupId)
            .map((i) => [i.yearId, i.sanctioned])
        ) as Record<string, number>,
      }))
      .sort((a, b) => byName(a.name, b.name)),
    groups: ctx.groups.map((g) => ({
      id: g.id,
      name: g.name,
      parentId: g.parentId,
    })),
    levels: ctx.org.groupLevels,
  }
}

/** Counts a group as a program, or changes its level and duration. */
export async function saveProgram(
  slug: string,
  user: User,
  input: z.infer<typeof programSchema>
) {
  const ctx = await editor(slug, user)
  if (!ctx.groups.some((g) => g.id === input.groupId))
    throw notFound("No such class here.")
  // A program can't sit inside another: its students would count twice.
  const parents = new Map(ctx.groups.map((g) => [g.id, g.parentId]))
  const existing = await getDb()
    .select({ groupId: accreditationPrograms.groupId })
    .from(accreditationPrograms)
    .where(eq(accreditationPrograms.orgId, ctx.org.id))
  const others = new Set(
    existing.map((e) => e.groupId).filter((id) => id !== input.groupId)
  )
  for (let at = parents.get(input.groupId); at; at = parents.get(at))
    if (others.has(at))
      throw new ApiError(
        409,
        "nested_program",
        `It's inside ${pathName(ctx, at)}, already a program.`
      )
  if (
    [...others].some((id) => {
      for (let at = parents.get(id); at; at = parents.get(at))
        if (at === input.groupId) return true
      return false
    })
  )
    throw new ApiError(
      409,
      "nested_program",
      "A class inside it is already a program."
    )
  await getDb()
    .insert(accreditationPrograms)
    .values({ orgId: ctx.org.id, ...input })
    .onConflictDoUpdate({
      target: accreditationPrograms.groupId,
      set: { level: input.level, durationYears: input.durationYears },
    })
  await writeAudit(
    ctx,
    "accreditation.program",
    `${pathName(ctx, input.groupId)}: a ${LEVEL_LABEL[input.level].toLowerCase()} program of ${input.durationYears} ${input.durationYears === 1 ? "year" : "years"}`
  )
  return { ok: true }
}

/** Stops counting a group as a program (its intakes go with it). */
export async function deleteProgram(slug: string, user: User, groupId: string) {
  const ctx = await editor(slug, user)
  if (!z.uuid().safeParse(groupId).success) throw notFound("Not found")
  const [gone] = await getDb()
    .delete(accreditationPrograms)
    .where(
      and(
        eq(accreditationPrograms.groupId, groupId),
        eq(accreditationPrograms.orgId, ctx.org.id)
      )
    )
    .returning()
  if (!gone) throw notFound("Not a program here.")
  await writeAudit(
    ctx,
    "accreditation.program",
    `${pathName(ctx, groupId)} no longer counted as a program`
  )
  return { ok: true }
}

/** Sets (or clears) a program's sanctioned intake for an academic year. */
export async function setIntake(
  slug: string,
  user: User,
  groupId: string,
  input: z.infer<typeof intakeSchema>
) {
  const ctx = await editor(slug, user)
  if (!z.uuid().safeParse(groupId).success) throw notFound("Not found")
  const db = getDb()
  const [[program], [year]] = await Promise.all([
    db
      .select({ groupId: accreditationPrograms.groupId })
      .from(accreditationPrograms)
      .where(
        and(
          eq(accreditationPrograms.groupId, groupId),
          eq(accreditationPrograms.orgId, ctx.org.id)
        )
      ),
    db
      .select({ id: academicYears.id, name: academicYears.name })
      .from(academicYears)
      .where(
        and(
          eq(academicYears.id, input.yearId),
          eq(academicYears.orgId, ctx.org.id)
        )
      ),
  ])
  if (!program) throw notFound("Not a program here.")
  if (!year) throw notFound("No such academic year here.")
  if (input.sanctioned === null)
    await db
      .delete(programIntakes)
      .where(
        and(
          eq(programIntakes.groupId, groupId),
          eq(programIntakes.yearId, input.yearId)
        )
      )
  else
    await db
      .insert(programIntakes)
      .values({ groupId, yearId: input.yearId, sanctioned: input.sanctioned })
      .onConflictDoUpdate({
        target: [programIntakes.groupId, programIntakes.yearId],
        set: { sanctioned: input.sanctioned },
      })
  await writeAudit(
    ctx,
    "accreditation.intake",
    `${pathName(ctx, groupId)}, ${year.name}: sanctioned intake ${input.sanctioned ?? "cleared"}`
  )
  return { ok: true }
}

/** Every program of the organization, for the tables. */
export async function programsOf(ctx: OrgContext) {
  return getDb()
    .select()
    .from(accreditationPrograms)
    .where(eq(accreditationPrograms.orgId, ctx.org.id))
    .orderBy(asc(accreditationPrograms.createdAt))
}

/** The organization's NIRF and NAAC settings: its own state. */
export async function accreditationSettings(slug: string, user: User) {
  const { ctx, can } = await accreditationContext(slug, user)
  return { can, settings: readAccreditationSettings(ctx.org.moduleSettings) }
}

/** Sets the organization's own state (one of India's states and union territories). */
export async function saveAccreditationSettings(
  slug: string,
  user: User,
  input: z.infer<typeof accreditationSettingsSchema>
) {
  const ctx = await editor(slug, user)
  if (
    input.state !== "" &&
    !(INDIAN_STATES as readonly string[]).includes(input.state)
  )
    throw new ApiError(
      400,
      "bad_state",
      "Choose one of India's states or union territories."
    )
  const before = readAccreditationSettings(ctx.org.moduleSettings).state
  await getDb()
    .update(organizations)
    .set({
      moduleSettings: {
        ...(ctx.org.moduleSettings ?? {}),
        accreditation: { state: input.state },
      },
    })
    .where(eq(organizations.id, ctx.org.id))
  await writeAudit(
    ctx,
    "accreditation.settings",
    "Changed the institution's state",
    {
      changes: [
        { field: "State", from: before || "—", to: input.state || "—" },
      ],
    }
  )
  return { settings: { state: input.state } }
}

/** Starts the year's PDF pack as a background job; logged, as every download is. */
export async function startPack(slug: string, user: User, yearId: string) {
  const { ctx } = await accreditationContext(slug, user)
  const [year] = await getDb()
    .select({ id: academicYears.id, name: academicYears.name })
    .from(academicYears)
    .where(
      and(eq(academicYears.id, yearId), eq(academicYears.orgId, ctx.org.id))
    )
  if (!year) throw notFound("No such academic year here.")
  const { enqueue, kickJobs } = await import("@/features/jobs/server")
  const job = await enqueue(getDb(), {
    kind: "accreditation.pdf",
    orgId: ctx.org.id,
    userId: user.id,
    input: { slug, yearId },
  })
  kickJobs()
  await writeAudit(
    ctx,
    "accreditation.download",
    `Downloaded the NIRF and NAAC pack for ${year.name}`
  )
  return { job }
}
