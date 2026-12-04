import {
  alumni,
  getDb,
  groupMembers,
  sql,
  users,
  type User,
} from "@workspace/db"
import { inTouch, readAlumniLine } from "@workspace/judge"

import { freeHandles } from "@/features/catalog/server"
import {
  canFor,
  giveRoles,
  heldAnywhere,
  orgContext,
  systemRole,
  writeAudit,
  type OrgContext,
} from "@/features/orgs/server"
import { ApiError, notFound } from "@/lib/api/route"
import { likeTerm, paged } from "@/lib/api/paging"
import { unseal } from "@/lib/sealed"

import type { AddAlumnusInput } from "./schemas"
import { welcomeAlumni } from "./welcome"

/*
 * Alumni (the owner's decisions, 4 December 2026; rules in packages/judge/src/alumni.ts). The
 * register is `alumni`: graduates are added when marked graduated (./graduates.ts), older batches
 * by the office. Alumni keep their own profile (./profile.ts); the directory shows those who chose
 * to be listed to other alumni and current students (./directory.ts).
 */

const { and, asc, eq, sql: raw } = { ...sql, sql: sql.sql }

export const SEAL = "alumni"

/** An organization with Alumni on, what this person may do, and whether they're an alumnus or a student. */
export async function alumniContext(slug: string, user: User) {
  const ctx = await orgContext(slug, user)
  if (!ctx.modules.has("alumni"))
    throw notFound("The alumni network isn't switched on here.")
  const active = ctx.membership?.status === "active"
  const db = getDb()
  const [[alumnus], [seat]] = await Promise.all([
    active
      ? db
          .select({ userId: alumni.userId })
          .from(alumni)
          .where(and(eq(alumni.orgId, ctx.org.id), eq(alumni.userId, user.id)))
      : Promise.resolve([]),
    active
      ? db
          .select({ groupId: groupMembers.groupId })
          .from(groupMembers)
          .where(
            and(
              eq(groupMembers.userId, user.id),
              raw`${groupMembers.groupId} in (select id from org_groups where org_id = ${ctx.org.id})`
            )
          )
          .limit(1)
      : Promise.resolve([]),
  ])
  const posts = canFor(ctx, "alumni.posts", [])
  const view = canFor(ctx, "alumni.view", [])
  return {
    ctx,
    can: { view, posts, add: canFor(ctx, "alumni.add", []) },
    isAlumnus: Boolean(alumnus),
    /** A current student: seated in a class and holding nothing that grants. */
    isStudent: Boolean(seat) && heldAnywhere(ctx).length === 0,
  }
}

function need(ok: boolean, what: string) {
  if (!ok) throw new ApiError(403, "forbidden", what)
}

const registerWhere = (
  orgId: string,
  f: { q?: string; year?: number | null; branch?: string }
) =>
  and(
    eq(alumni.orgId, orgId),
    f.year ? eq(alumni.passingYear, f.year) : undefined,
    f.branch ? eq(alumni.branch, f.branch) : undefined,
    f.q
      ? raw`(${users.name} ilike ${likeTerm(f.q)} or ${users.email} ilike ${likeTerm(f.q)} or ${alumni.company} ilike ${likeTerm(f.q)} or ${alumni.city} ilike ${likeTerm(f.q)})`
      : undefined
  )

/** The office's register: everyone, listed or not, with contact details, 50 a page. */
export async function alumniRegister(
  slug: string,
  user: User,
  f: { page: number; q?: string; year?: number | null; branch?: string }
) {
  const { ctx, can } = await alumniContext(slug, user)
  need(can.view, "The alumni register is for the alumni office.")
  const db = getDb()
  const where = registerWhere(ctx.org.id, f)
  const now = new Date()
  const [page, years, branches, [counts]] = await Promise.all([
    paged({
      page: f.page,
      perPage: 50,
      count: async () =>
        Number(
          (
            await db
              .select({ n: raw<number>`count(*)` })
              .from(alumni)
              .innerJoin(users, eq(users.id, alumni.userId))
              .where(where)
          )[0]?.n ?? 0
        ),
      rows: (limit, offset) =>
        db
          .select({ a: alumni, name: users.name, email: users.email })
          .from(alumni)
          .innerJoin(users, eq(users.id, alumni.userId))
          .where(where)
          .orderBy(
            raw`${alumni.passingYear} desc nulls last`,
            asc(users.name),
            asc(users.email)
          )
          .limit(limit)
          .offset(offset),
    }),
    db
      .selectDistinct({ year: alumni.passingYear })
      .from(alumni)
      .where(eq(alumni.orgId, ctx.org.id))
      .orderBy(raw`1 desc nulls last`),
    db
      .selectDistinct({ branch: alumni.branch })
      .from(alumni)
      .where(and(eq(alumni.orgId, ctx.org.id), raw`${alumni.branch} <> ''`))
      .orderBy(asc(alumni.branch)),
    db
      .select({
        total: raw<number>`count(*)::int`,
        inTouch: raw<number>`count(*) filter (where ${alumni.profileUpdatedAt} > now() - interval '365 days')::int`,
        listed: raw<number>`count(*) filter (where ${alumni.listed})::int`,
      })
      .from(alumni)
      .where(eq(alumni.orgId, ctx.org.id)),
  ])
  return {
    ...page,
    items: page.items.map(({ a, name, email }) => ({
      userId: a.userId,
      name: name ?? email,
      email,
      phone: unseal(SEAL, a.phone),
      passingYear: a.passingYear,
      branch: a.branch,
      source: a.source,
      company: a.company,
      role: a.role,
      city: a.city,
      higherStudies: a.higherStudies,
      linkedin: a.linkedin,
      listed: a.listed,
      contactable: a.contactable,
      inTouch: inTouch(a.profileUpdatedAt, now),
      profileUpdatedAt: a.profileUpdatedAt,
    })),
    years: years.map((y) => y.year),
    branches: branches.map((b) => b.branch),
    counts: counts ?? { total: 0, inTouch: 0, listed: 0 },
    can,
  }
}

type NewAlumnus = {
  email: string
  name: string
  passingYear: number
  branch: string
}

/**
 * Adds alumni the office knows of: accounts made for new addresses (waiting for their first
 * sign-in), active memberships with the Member role and no class (so never counted as students),
 * and a register row. Anyone already an alumnus is left as they are.
 */
async function addAlumni(ctx: OrgContext, people: NewAlumnus[]) {
  const db = getDb()
  const emails = [...new Set(people.map((p) => p.email))]
  const added = await db.transaction(async (tx) => {
    const handles = await freeHandles(emails, tx)
    await tx.execute(raw`
      insert into users (email, name, handle)
      select e, n, h from unnest(${raw.param(emails)}::text[],
        ${raw.param(emails.map((e) => people.find((p) => p.email === e)!.name))}::text[],
        ${raw.param(emails.map((e) => handles.get(e)!))}::text[]) as x(e, n, h)
      on conflict (email) do nothing`)
    const found = await tx
      .select({ id: users.id, email: users.email, name: users.name })
      .from(users)
      .where(sql.inArray(users.email, emails))
    const idOf = new Map(found.map((u) => [u.email, u.id]))
    const ids = [...idOf.values()]
    // Names for accounts that had none.
    const unnamed = found.filter((u) => !u.name)
    if (unnamed.length)
      await tx.execute(raw`
        update users set name = x.n from unnest(${raw.param(unnamed.map((u) => u.id))}::uuid[],
          ${raw.param(unnamed.map((u) => people.find((p) => p.email === u.email)!.name))}::text[]) as x(i, n)
        where users.id = x.i and users.name is null`)
    await tx.execute(raw`
      insert into org_members (org_id, user_id, status, share_progress, joined_via)
      select ${ctx.org.id}, u, 'active', false, 'alumni' from unnest(${raw.param(ids)}::uuid[]) as x(u)
      on conflict (org_id, user_id) do update set status = 'active'
        where org_members.status <> 'active'`)
    const member = await systemRole(tx, ctx.org.id, "member")
    await giveRoles(
      tx,
      ctx.org.id,
      member.id,
      ids.map((id) => ({ id, group: null }))
    )
    const rows = people.map((p) => ({
      orgId: ctx.org.id,
      userId: idOf.get(p.email)!,
      passingYear: p.passingYear,
      branch: p.branch,
      source: "added" as const,
    }))
    const inserted = []
    for (let i = 0; i < rows.length; i += 2000)
      inserted.push(
        ...(await tx
          .insert(alumni)
          .values(rows.slice(i, i + 2000))
          .onConflictDoNothing()
          .returning({ userId: alumni.userId }))
      )
    return inserted.map((r) => r.userId)
  })
  await welcomeAlumni(ctx, added)
  return added
}

/** One alumnus the office adds. */
export async function addAlumnus(
  slug: string,
  user: User,
  input: AddAlumnusInput
) {
  const { ctx, can } = await alumniContext(slug, user)
  need(can.add, "Adding alumni is for the alumni office.")
  const added = await addAlumni(ctx, [input])
  if (added.length === 0)
    throw new ApiError(
      409,
      "already_alumnus",
      "They're already in the alumni register."
    )
  await writeAudit(
    ctx,
    "alumni.add",
    `Added ${input.name} (${input.passingYear}${input.branch ? `, ${input.branch}` : ""}) to the alumni register`
  )
  return { added: 1 }
}

export const MAX_ALUMNI_LINES = 5000

/**
 * A pasted list (email, name, passing year, branch), all or nothing: every line is checked first,
 * and nothing is written while any is wrong.
 */
export async function importAlumni(slug: string, user: User, text: string) {
  const { ctx, can } = await alumniContext(slug, user)
  need(can.add, "Adding alumni is for the alumni office.")
  const thisYear = new Date().getUTCFullYear()
  const lines = text
    .split(/\r?\n/)
    .map((l, i) => ({ n: i + 1, l: l.trim() }))
    .filter((x) => x.l && !/^email\b/i.test(x.l))
  if (lines.length === 0)
    throw new ApiError(400, "empty", "Paste at least one line.")
  if (lines.length > MAX_ALUMNI_LINES)
    throw new ApiError(
      400,
      "too_many",
      `At most ${MAX_ALUMNI_LINES} lines at a time.`
    )
  const problems: { line: number; error: string }[] = []
  const people: NewAlumnus[] = []
  const seen = new Set<string>()
  for (const { n, l } of lines) {
    const r = readAlumniLine(l, thisYear)
    if (!r.ok) problems.push({ line: n, error: r.error })
    else if (seen.has(r.value.email))
      problems.push({ line: n, error: "This address is on an earlier line" })
    else {
      seen.add(r.value.email)
      people.push(r.value)
    }
  }
  if (problems.length) return { added: 0, skipped: 0, problems }
  const added = await addAlumni(ctx, people)
  await writeAudit(
    ctx,
    "alumni.import",
    `Added ${added.length} alumni from a list of ${people.length}`
  )
  return {
    added: added.length,
    skipped: people.length - added.length,
    problems,
  }
}
