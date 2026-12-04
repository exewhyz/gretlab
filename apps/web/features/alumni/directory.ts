import { alumni, getDb, sql, users, type User } from "@workspace/db"
import { inTouch, seenAs, type Alumnus } from "@workspace/judge"

import { writeAudit } from "@/features/orgs/server"
import { ApiError, notFound } from "@/lib/api/route"
import { likeTerm, paged } from "@/lib/api/paging"
import { seal, unseal } from "@/lib/sealed"

import type { AlumniProfileInput } from "./schemas"
import { alumniContext, SEAL } from "./server"

const { and, asc, eq, sql: raw } = { ...sql, sql: sql.sql }

type Row = { a: typeof alumni.$inferSelect; name: string | null; email: string }

const asAlumnus = ({ a, name, email }: Row): Alumnus => ({
  userId: a.userId,
  name,
  email,
  phone: unseal(SEAL, a.phone),
  passingYear: a.passingYear,
  branch: a.branch,
  company: a.company,
  role: a.role,
  city: a.city,
  higherStudies: a.higherStudies,
  linkedin: a.linkedin,
  note: a.note,
  listed: a.listed,
  contactable: a.contactable,
  updatedAt: a.profileUpdatedAt,
})

/** An alumnus's own profile. */
export async function myAlumniProfile(slug: string, user: User) {
  const { ctx, isAlumnus } = await alumniContext(slug, user)
  if (!isAlumnus)
    throw new ApiError(
      403,
      "not_alumnus",
      "This is for the organization's alumni."
    )
  const [row] = await getDb()
    .select({ a: alumni, name: users.name, email: users.email })
    .from(alumni)
    .innerJoin(users, eq(users.id, alumni.userId))
    .where(and(eq(alumni.orgId, ctx.org.id), eq(alumni.userId, user.id)))
  const me = asAlumnus(row!)
  return { profile: { ...me, inTouch: inTouch(me.updatedAt, new Date()) } }
}

/** Saves an alumnus's own profile; saving is what counts as being in touch. */
export async function saveAlumniProfile(
  slug: string,
  user: User,
  input: AlumniProfileInput
) {
  const { ctx, isAlumnus } = await alumniContext(slug, user)
  if (!isAlumnus)
    throw new ApiError(
      403,
      "not_alumnus",
      "This is for the organization's alumni."
    )
  await getDb()
    .update(alumni)
    .set({
      company: input.company,
      role: input.role,
      city: input.city,
      higherStudies: input.higherStudies,
      linkedin: input.linkedin,
      note: input.note,
      phone: input.phone ? seal(SEAL, input.phone) : null,
      listed: input.listed,
      contactable: input.contactable,
      profileUpdatedAt: new Date(),
    })
    .where(and(eq(alumni.orgId, ctx.org.id), eq(alumni.userId, user.id)))
  await writeAudit(
    ctx,
    "alumni.profile",
    `Updated their alumni profile${input.listed ? " (in the directory)" : " (not in the directory)"}`
  )
  return myAlumniProfile(slug, user)
}

/**
 * The directory: listed alumni for other alumni and current students, with contact details only
 * from those who chose to be contactable; everyone, with contact details, for the office.
 */
export async function alumniDirectory(
  slug: string,
  user: User,
  f: { page: number; q?: string; year?: number | null; branch?: string }
) {
  const { ctx, can, isAlumnus, isStudent } = await alumniContext(slug, user)
  if (ctx.membership?.status !== "active" && !can.view)
    throw notFound("Organization not found")
  if (!isAlumnus && !isStudent && !can.view)
    throw new ApiError(
      403,
      "forbidden",
      "The alumni directory is for alumni and current students."
    )
  const office = can.view
  const db = getDb()
  const where = and(
    eq(alumni.orgId, ctx.org.id),
    office
      ? undefined
      : raw`(${alumni.listed} or ${alumni.userId} = ${user.id})`,
    f.year ? eq(alumni.passingYear, f.year) : undefined,
    f.branch ? eq(alumni.branch, f.branch) : undefined,
    f.q
      ? raw`(${users.name} ilike ${likeTerm(f.q)} or ${alumni.company} ilike ${likeTerm(f.q)} or ${alumni.city} ilike ${likeTerm(f.q)} or ${alumni.role} ilike ${likeTerm(f.q)})`
      : undefined
  )
  const visible = and(
    eq(alumni.orgId, ctx.org.id),
    office ? undefined : eq(alumni.listed, true)
  )
  const [page, years, branches] = await Promise.all([
    paged({
      page: f.page,
      perPage: 24,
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
      .where(visible)
      .orderBy(raw`1 desc nulls last`),
    db
      .selectDistinct({ branch: alumni.branch })
      .from(alumni)
      .where(and(visible, raw`${alumni.branch} <> ''`))
      .orderBy(asc(alumni.branch)),
  ])
  return {
    ...page,
    items: page.items.flatMap((row) => {
      const a = asAlumnus(row)
      const seen = seenAs(
        a,
        office ? "office" : a.userId === user.id ? "self" : "member"
      )
      if (!seen) return []
      return [
        {
          userId: seen.userId,
          name: seen.name ?? "",
          email: seen.email,
          phone: seen.phone,
          passingYear: seen.passingYear,
          branch: seen.branch,
          company: seen.company,
          role: seen.role,
          city: seen.city,
          higherStudies: seen.higherStudies,
          linkedin: seen.linkedin,
          note: seen.note,
          listed: seen.listed,
          me: seen.userId === user.id,
        },
      ]
    }),
    years: years.map((y) => y.year).filter((y): y is number => y !== null),
    branches: branches.map((b) => b.branch),
    isAlumnus,
    office,
  }
}

/** What an alumnus's home shows: their profile's state and the directory's size. */
export async function alumniHome(orgId: string, userId: string) {
  const db = getDb()
  const [[row], [listed]] = await Promise.all([
    db
      .select({
        updatedAt: alumni.profileUpdatedAt,
        listed: alumni.listed,
        passingYear: alumni.passingYear,
        branch: alumni.branch,
        company: alumni.company,
        role: alumni.role,
      })
      .from(alumni)
      .where(and(eq(alumni.orgId, orgId), eq(alumni.userId, userId))),
    db
      .select({ n: raw<number>`count(*)::int` })
      .from(alumni)
      .where(and(eq(alumni.orgId, orgId), eq(alumni.listed, true))),
  ])
  if (!row) return null
  return {
    ...row,
    inTouch: inTouch(row.updatedAt, new Date()),
    directory: listed?.n ?? 0,
  }
}
