import {
  alumni,
  alumniInterests,
  alumniPosts,
  getDb,
  orgMembers,
  placementProfiles,
  sql,
  users,
  type User,
} from "@workspace/db"
import { postOpen } from "@workspace/judge"

import { notify } from "@/features/notifications/server"
import { writeAudit } from "@/features/orgs/server"
import { ApiError, notFound } from "@/lib/api/route"
import { paged } from "@/lib/api/paging"
import { orgPages } from "@/lib/paths"

import type { AlumniPostInput } from "./schemas"
import { alumniContext } from "./server"

/*
 * Alumni posts (the owner's decisions, 4 December 2026): notices and events from the alumni
 * office, told to every alumnus; jobs and internships from alumni or the office, which current
 * students answer with "I'm interested" (their name, email and résumé link go to the poster,
 * once). The office hides posts; alumni post at most 10 a day.
 */

const { and, desc, eq, sql: raw } = { ...sql, sql: sql.sql }

export const POSTS_A_DAY = 10

/** Who may read posts here, and what else they may do. */
async function readers(slug: string, user: User) {
  const r = await alumniContext(slug, user)
  const office = r.can.view || r.can.posts
  if (r.ctx.membership?.status !== "active" && !office)
    throw notFound("Organization not found")
  if (!r.isAlumnus && !r.isStudent && !office)
    throw new ApiError(
      403,
      "forbidden",
      "Alumni posts are for alumni and current students."
    )
  return r
}

/** Posts, newest first (?kind); hidden ones only for the office. */
export async function listPosts(
  slug: string,
  user: User,
  f: { page: number; kind?: "notice" | "event" | "job" }
) {
  const { ctx, can, isAlumnus, isStudent } = await readers(slug, user)
  const db = getDb()
  const where = and(
    eq(alumniPosts.orgId, ctx.org.id),
    f.kind ? eq(alumniPosts.kind, f.kind) : undefined,
    can.posts ? undefined : eq(alumniPosts.hidden, false)
  )
  const page = await paged({
    page: f.page,
    perPage: 20,
    count: async () =>
      Number(
        (
          await db
            .select({ n: raw<number>`count(*)` })
            .from(alumniPosts)
            .where(where)
        )[0]?.n ?? 0
      ),
    rows: (limit, offset) =>
      db
        .select({
          p: alumniPosts,
          author: users.name,
          authorEmail: users.email,
          interested: raw<number>`(select count(*)::int from alumni_interests i where i.post_id = ${alumniPosts.id})`,
          mine: raw<boolean>`exists (select 1 from alumni_interests i where i.post_id = ${alumniPosts.id} and i.user_id = ${user.id})`,
        })
        .from(alumniPosts)
        .leftJoin(users, eq(users.id, alumniPosts.authorId))
        .where(where)
        .orderBy(desc(alumniPosts.createdAt))
        .limit(limit)
        .offset(offset),
  })
  const now = new Date()
  return {
    ...page,
    items: page.items.map(({ p, author, authorEmail, interested, mine }) => {
      const own = p.authorId === user.id
      return {
        id: p.id,
        kind: p.kind,
        title: p.title,
        body: p.body,
        company: p.company,
        jobType: p.jobType,
        location: p.location,
        apply: p.apply,
        closesOn: p.closesOn,
        startsAt: p.startsAt,
        endsAt: p.endsAt,
        link: p.link,
        hidden: p.hidden,
        createdAt: p.createdAt,
        author: author ?? authorEmail ?? "Former member",
        open: postOpen(p, now),
        own,
        /** How many students said they're interested: for the poster and the office. */
        interested: own || can.posts ? interested : null,
        /** Whether I said so. */
        iAmInterested: mine,
      }
    }),
    can: {
      notices: can.posts,
      jobs: isAlumnus || can.posts,
      interest: isStudent,
      hide: can.posts,
    },
  }
}

/** A new post. Notices and events tell every alumnus here. */
export async function createPost(
  slug: string,
  user: User,
  input: AlumniPostInput
) {
  const { ctx, can, isAlumnus } = await readers(slug, user)
  if (input.kind === "job" ? !(isAlumnus || can.posts) : !can.posts)
    throw new ApiError(
      403,
      "forbidden",
      input.kind === "job"
        ? "Jobs are posted by alumni and the alumni office."
        : "Notices and events come from the alumni office."
    )
  const db = getDb()
  if (!can.posts) {
    const [row] = await db
      .select({ n: raw<number>`count(*)::int` })
      .from(alumniPosts)
      .where(
        and(
          eq(alumniPosts.orgId, ctx.org.id),
          eq(alumniPosts.authorId, user.id),
          raw`${alumniPosts.createdAt} > now() - interval '1 day'`
        )
      )
    if ((row?.n ?? 0) >= POSTS_A_DAY)
      throw new ApiError(
        429,
        "too_many_posts",
        `At most ${POSTS_A_DAY} posts a day.`
      )
  }
  const [post] = await db
    .insert(alumniPosts)
    .values({
      orgId: ctx.org.id,
      authorId: user.id,
      kind: input.kind,
      title: input.title,
      body: input.body,
      ...(input.kind === "event"
        ? {
            startsAt: new Date(input.startsAt),
            endsAt: new Date(input.endsAt),
            location: input.location,
            link: input.link,
          }
        : {}),
      ...(input.kind === "job"
        ? {
            company: input.company,
            jobType: input.jobType,
            location: input.location,
            apply: input.apply,
            closesOn: input.closesOn,
          }
        : {}),
    })
    .returning()
  await writeAudit(
    ctx,
    "alumni.post",
    `Posted ${input.kind === "job" ? `a ${input.jobType}` : `a${input.kind === "event" ? "n event" : " notice"}`} for alumni: ${input.title.slice(0, 120)}`
  )
  if (input.kind !== "job") {
    const everyone = await db
      .select({ userId: alumni.userId })
      .from(alumni)
      .innerJoin(
        orgMembers,
        and(
          eq(orgMembers.orgId, alumni.orgId),
          eq(orgMembers.userId, alumni.userId),
          eq(orgMembers.status, "active")
        )
      )
      .where(eq(alumni.orgId, ctx.org.id))
    await notify(
      everyone.map((a) => a.userId).filter((id) => id !== user.id),
      {
        kind: "alumni_post",
        orgId: ctx.org.id,
        title: `${input.kind === "event" ? "Alumni event" : "Alumni notice"}: ${input.title.slice(0, 100)}`,
        body: input.body.slice(0, 200),
        href: orgPages(ctx.org.slug).alumni,
      }
    )
  }
  return { post: post! }
}

async function postHere(orgId: string, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw notFound("Post not found")
  const [post] = await getDb()
    .select()
    .from(alumniPosts)
    .where(and(eq(alumniPosts.id, id), eq(alumniPosts.orgId, orgId)))
  if (!post) throw notFound("Post not found")
  return post
}

/** The office hides a post, or shows it again. */
export async function hidePost(
  slug: string,
  user: User,
  id: string,
  hidden: boolean
) {
  const { ctx, can } = await readers(slug, user)
  if (!can.posts)
    throw new ApiError(
      403,
      "forbidden",
      "Hiding posts is for the alumni office."
    )
  const post = await postHere(ctx.org.id, id)
  await getDb()
    .update(alumniPosts)
    .set({ hidden, updatedAt: new Date() })
    .where(eq(alumniPosts.id, post.id))
  await writeAudit(
    ctx,
    hidden ? "alumni.hide" : "alumni.show",
    `${hidden ? "Hid" : "Showed again"} the alumni post "${post.title.slice(0, 120)}"`
  )
  return { hidden }
}

/** The poster deletes their own post. */
export async function deletePost(slug: string, user: User, id: string) {
  const { ctx, can } = await readers(slug, user)
  const post = await postHere(ctx.org.id, id)
  if (post.authorId !== user.id && !can.posts)
    throw new ApiError(
      403,
      "forbidden",
      "Only its poster or the office can delete a post."
    )
  await getDb().delete(alumniPosts).where(eq(alumniPosts.id, post.id))
  await writeAudit(
    ctx,
    "alumni.delete",
    `Deleted the alumni post "${post.title.slice(0, 120)}"`
  )
  return { deleted: true }
}

/**
 * A current student is interested in an open job: their name, email and résumé link go to its
 * poster, once.
 */
export async function showInterest(slug: string, user: User, id: string) {
  const { ctx, isStudent } = await readers(slug, user)
  if (!isStudent)
    throw new ApiError(403, "forbidden", "This is for current students.")
  const post = await postHere(ctx.org.id, id)
  if (post.kind !== "job" || post.hidden) throw notFound("Post not found")
  if (!postOpen(post, new Date()))
    throw new ApiError(409, "closed", "This post has closed.")
  const db = getDb()
  const [added] = await db
    .insert(alumniInterests)
    .values({ postId: post.id, userId: user.id })
    .onConflictDoNothing()
    .returning()
  if (!added) return { interested: true, already: true }
  if (post.authorId && post.authorId !== user.id)
    await notify([post.authorId], {
      kind: "alumni_interest",
      orgId: ctx.org.id,
      title: `${user.name ?? user.email} is interested in "${post.title.slice(0, 80)}"`,
      body: "Their name, email and résumé link are on your post.",
      href: orgPages(ctx.org.slug).alumni,
    })
  return { interested: true, already: false }
}

/** Who's interested in a post: for its poster and the office. */
export async function interestsIn(slug: string, user: User, id: string) {
  const { ctx, can } = await readers(slug, user)
  const post = await postHere(ctx.org.id, id)
  if (post.authorId !== user.id && !can.posts) throw notFound("Post not found")
  const rows = await getDb()
    .select({
      name: users.name,
      email: users.email,
      resume: placementProfiles.resumeUrl,
      at: alumniInterests.createdAt,
    })
    .from(alumniInterests)
    .innerJoin(users, eq(users.id, alumniInterests.userId))
    .leftJoin(
      placementProfiles,
      and(
        eq(placementProfiles.orgId, ctx.org.id),
        eq(placementProfiles.userId, alumniInterests.userId)
      )
    )
    .where(eq(alumniInterests.postId, post.id))
    .orderBy(alumniInterests.createdAt)
  return {
    people: rows.map((r) => ({
      name: r.name ?? r.email,
      email: r.email,
      resume: r.resume || null,
      at: r.at,
    })),
  }
}
