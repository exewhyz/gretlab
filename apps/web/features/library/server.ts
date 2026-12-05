import {
  collectionItems,
  collections,
  contentShares,
  courses,
  templates,
  getDb,
  organizations,
  problems,
  problemTags,
  questions,
  sql,
  tags,
  testCases,
  users,
  type Sharing,
  type User,
} from "@workspace/db"

import { z } from "zod"

import { ApiError, notFound } from "@/lib/api/route"
import { likeTerm, pageOf } from "@/lib/api/paging"
import { saveProblem } from "@/features/problems/server"

import { sourceOf, usableBy, usableIds, type ShareKind } from "./sharing"
import { formerSlugsLike } from "@/features/problems/slugs"

const tableOf = (kind: ShareKind) =>
  kind === "problem" ? problems : kind === "question" ? questions : kind === "course" ? courses : templates

/*
 * The library: one place for an owner's content (the platform's, or one college's) and
 * what's shared with it. `orgId` is the owner, already authorized by the caller.
 */

const { and, asc, eq, inArray, isNull } = sql

type Kind = "problem" | "question"

const ownedBy = (orgId: string | null) =>
  orgId === null ? isNull(collections.orgId) : eq(collections.orgId, orgId)

const problemFields = {
  id: problems.id,
  slug: problems.slug,
  title: problems.title,
  level: problems.level,
  published: problems.published,
  listed: problems.listed,
  sharing: problems.sharing,
  orgId: problems.orgId,
  copiedFrom: problems.copiedFrom,
  updatedAt: problems.updatedAt,
}
const questionFields = {
  id: questions.id,
  title: questions.title,
  kind: questions.kind,
  points: questions.points,
  tags: questions.tags,
  accepted: questions.accepted,
  published: questions.published,
  sharing: questions.sharing,
  orgId: questions.orgId,
  copiedFrom: questions.copiedFrom,
  updatedAt: questions.updatedAt,
}
type ProblemRow = { [K in keyof typeof problemFields]: (typeof problems.$inferSelect)[K] }
type QuestionRow = { [K in keyof typeof questionFields]: (typeof questions.$inferSelect)[K] }

/**
 * What a library shows beside its rows: tags, collections, how many it's shared with and the
 * owner's name, looked up for just these rows (a page, or all of them) and joined by map.
 */
async function decorate(
  orgId: string | null,
  problemRows: ProblemRow[],
  questionRows: QuestionRow[]
) {
  const db = getDb()
  const pIds = problemRows.map((p) => p.id)
  const qIds = questionRows.map((q) => q.id)
  const ids = [...pIds, ...qIds]
  const orgIds = [
    ...new Set(
      [...problemRows, ...questionRows]
        .map((r) => r.orgId)
        .filter((o): o is string => o !== null)
    ),
  ]
  const [tagRows, members, shares, orgNames] = await Promise.all([
    pIds.length
      ? db
          .select({ problemId: problemTags.problemId, name: tags.name })
          .from(problemTags)
          .innerJoin(tags, eq(problemTags.tagId, tags.id))
          .where(sql.inArray(problemTags.problemId, pIds))
      : [],
    ids.length
      ? db
          .select({
            itemType: collectionItems.itemType,
            itemId: collectionItems.itemId,
            collectionId: collectionItems.collectionId,
          })
          .from(collectionItems)
          .innerJoin(collections, eq(collectionItems.collectionId, collections.id))
          .where(and(ownedBy(orgId), sql.inArray(collectionItems.itemId, ids)))
      : [],
    ids.length
      ? db
          .select({ itemType: contentShares.itemType, itemId: contentShares.itemId })
          .from(contentShares)
          .where(sql.inArray(contentShares.itemId, ids))
      : [],
    orgIds.length
      ? db
          .select({ id: organizations.id, name: organizations.name })
          .from(organizations)
          .where(sql.inArray(organizations.id, orgIds))
      : [],
  ])
  const add = <T>(map: Map<string, T[]>, key: string, value: T) =>
    map.set(key, [...(map.get(key) ?? []), value])
  const tagsOf = new Map<string, string[]>()
  for (const t of tagRows) add(tagsOf, t.problemId, t.name)
  const colsOf = new Map<string, string[]>()
  for (const m of members) add(colsOf, `${m.itemType}:${m.itemId}`, m.collectionId)
  const sharedCount = new Map<string, number>()
  for (const sh of shares)
    sharedCount.set(`${sh.itemType}:${sh.itemId}`, (sharedCount.get(`${sh.itemType}:${sh.itemId}`) ?? 0) + 1)
  const names = new Map(orgNames.map((o) => [o.id, o.name]))
  const nameOf = (id: string | null) =>
    id === null ? "Platform" : (names.get(id) ?? "A college")
  return {
    problems: problemRows.map((p) => ({
      ...p,
      kind: "problem" as const,
      source: sourceOf(p.orgId, orgId),
      owner: nameOf(p.orgId),
      tags: tagsOf.get(p.id) ?? [],
      collections: colsOf.get(`problem:${p.id}`) ?? [],
      sharedWith: sharedCount.get(`problem:${p.id}`) ?? 0,
    })),
    questions: questionRows.map(({ accepted, ...q }) => ({
      ...q,
      marksItself:
        q.kind === "single" || q.kind === "multiple" || (q.kind === "short" && accepted.length > 0),
      source: sourceOf(q.orgId, orgId),
      owner: nameOf(q.orgId),
      collections: colsOf.get(`question:${q.id}`) ?? [],
      sharedWith: sharedCount.get(`question:${q.id}`) ?? 0,
    })),
  }
}

/** The owner's collections, each with how many items are in it (counted in the database). */
async function collectionsOf(orgId: string | null) {
  const db = getDb()
  const [cols, sizes] = await Promise.all([
    db.select().from(collections).where(ownedBy(orgId)).orderBy(asc(collections.name)),
    db
      .select({ id: collectionItems.collectionId, n: sql.sql<number>`count(*)::int` })
      .from(collectionItems)
      .innerJoin(collections, eq(collectionItems.collectionId, collections.id))
      .where(ownedBy(orgId))
      .groupBy(collectionItems.collectionId),
  ])
  const size = new Map(sizes.map((s) => [s.id, s.n]))
  return cols.map((c) => ({ ...c, size: size.get(c.id) ?? 0 }))
}

/** Everything in the library at once (API callers and pickers): rows, collections, sharing. */
export async function getLibrary(orgId: string | null, userId?: string) {
  const db = getDb()
  const [problemRows, questionRows, cols] = await Promise.all([
    db
      .select(problemFields)
      .from(problems)
      .where(usableBy(problems, "problem", orgId, userId))
      .orderBy(asc(problems.title)),
    db
      .select(questionFields)
      .from(questions)
      .where(usableBy(questions, "question", orgId, userId))
      .orderBy(asc(questions.title)),
    collectionsOf(orgId),
  ])
  return { collections: cols, ...(await decorate(orgId, problemRows, questionRows)) }
}

export const libraryQuerySchema = z.object({
  kind: z.enum(["problem", "question"]).default("problem"),
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  q: z.string().trim().max(100).optional(),
  collection: z.uuid().optional(),
  source: z.enum(["ours", "platform", "shared"]).optional(),
  /** A problem's level, or a question's kind. */
  detail: z.string().trim().max(20).optional(),
  status: z.enum(["published", "draft"]).optional(),
})

export const LIBRARY_PAGE = 100

/**
 * A page of the library, searched and filtered in the database at any size: one kind, 100 at a
 * time, by title, with counts of each kind and the collections.
 */
export async function libraryPage(
  orgId: string | null,
  userId: string | undefined,
  f: z.infer<typeof libraryQuerySchema>
) {
  const db = getDb()
  const table = f.kind === "problem" ? problems : questions
  const usable = usableBy(table, f.kind, orgId, userId)
  const raw = sql.sql
  const term = f.q ? likeTerm(f.q) : null
  const where = and(
    usable,
    f.status ? eq(table.published, f.status === "published") : undefined,
    f.source === "ours"
      ? orgId === null
        ? isNull(table.orgId)
        : eq(table.orgId, orgId)
      : f.source === "platform"
        ? orgId === null
          ? raw`false`
          : isNull(table.orgId)
        : f.source === "shared"
          ? and(
              raw`${table.orgId} is not null`,
              orgId === null ? undefined : raw`${table.orgId} <> ${orgId}`
            )
          : undefined,
    f.detail
      ? f.kind === "problem"
        ? eq(problems.level, f.detail as typeof problems.$inferSelect.level)
        : eq(questions.kind, f.detail as typeof questions.$inferSelect.kind)
      : undefined,
    f.collection
      ? raw`exists (select 1 from collection_items ci where ci.collection_id = ${f.collection}
          and ci.item_type = ${f.kind} and ci.item_id = ${table.id})`
      : undefined,
    term
      ? f.kind === "problem"
        ? raw`(${problems.title} ilike ${term}
            or exists (select 1 from problem_tags pt join tags t on t.id = pt.tag_id
              where pt.problem_id = ${problems.id} and t.name ilike ${term})
            or exists (select 1 from organizations o where o.id = ${problems.orgId} and o.name ilike ${term})
            or (${problems.orgId} is null and 'Platform' ilike ${term}))`
        : raw`(${questions.title} ilike ${term} or ${questions.tags}::text ilike ${term}
            or exists (select 1 from organizations o where o.id = ${questions.orgId} and o.name ilike ${term})
            or (${questions.orgId} is null and 'Platform' ilike ${term}))`
      : undefined
  )
  const count = (t: typeof problems | typeof questions, k: Kind) =>
    db
      .select({ n: raw<number>`count(*)::int` })
      .from(t)
      .where(usableBy(t, k, orgId, userId))
      .then((r) => r[0]?.n ?? 0)
  const [[matched], problemCount, questionCount, cols] = await Promise.all([
    db.select({ n: raw<number>`count(*)::int` }).from(table).where(where),
    count(problems, "problem"),
    count(questions, "question"),
    collectionsOf(orgId),
  ])
  const total = matched?.n ?? 0
  const at = pageOf(total, f.page, LIBRARY_PAGE)
  const rows =
    f.kind === "problem"
      ? await decorate(
          orgId,
          await db
            .select(problemFields)
            .from(problems)
            .where(where)
            .orderBy(asc(problems.title), asc(problems.id))
            .limit(LIBRARY_PAGE)
            .offset(at.offset),
          []
        ).then((d) => d.problems)
      : await decorate(
          orgId,
          [],
          await db
            .select(questionFields)
            .from(questions)
            .where(where)
            .orderBy(asc(questions.title), asc(questions.id))
            .limit(LIBRARY_PAGE)
            .offset(at.offset)
        ).then((d) => d.questions)
  return {
    kind: f.kind,
    items: rows,
    total,
    page: at.page,
    pages: at.pages,
    perPage: LIBRARY_PAGE,
    counts: { problems: problemCount, questions: questionCount },
    collections: cols,
  }
}

/* ---------- collections ---------- */

async function collectionOf(orgId: string | null, id: string) {
  const [row] = await getDb()
    .select()
    .from(collections)
    .where(and(eq(collections.id, id), ownedBy(orgId)))
  if (!row) throw notFound("Collection not found")
  return row
}

export async function saveCollection(
  orgId: string | null,
  id: string | null,
  input: { name: string; description: string }
) {
  if (id) {
    await collectionOf(orgId, id)
    const [row] = await getDb().update(collections).set(input).where(eq(collections.id, id)).returning()
    return row!
  }
  const [row] = await getDb().insert(collections).values({ ...input, orgId }).returning()
  return row!
}

export async function deleteCollection(orgId: string | null, id: string) {
  await collectionOf(orgId, id)
  // The items stay in the library; only the folder goes.
  await getDb().delete(collections).where(eq(collections.id, id))
}

/** Adds items to a collection, or takes them out. Only items the owner can use. */
export async function changeCollection(
  orgId: string | null,
  id: string,
  input: { add?: { kind: Kind; id: string }[]; remove?: { kind: Kind; id: string }[] },
  userId?: string
) {
  await collectionOf(orgId, id)
  const db = getDb()
  for (const kind of ["problem", "question"] as const) {
    const adding = (input.add ?? []).filter((i) => i.kind === kind).map((i) => i.id)
    const usable = await usableIds(kind, adding, orgId, userId)
    if (adding.some((x) => !usable.has(x))) {
      throw new ApiError(400, "not_shared", "Only content you can use goes in your collections.")
    }
    if (adding.length) {
      await db
        .insert(collectionItems)
        .values(adding.map((itemId) => ({ collectionId: id, itemType: kind, itemId })))
        .onConflictDoNothing()
    }
    const removing = (input.remove ?? []).filter((i) => i.kind === kind).map((i) => i.id)
    if (removing.length) {
      await db
        .delete(collectionItems)
        .where(
          and(
            eq(collectionItems.collectionId, id),
            eq(collectionItems.itemType, kind),
            inArray(collectionItems.itemId, removing)
          )
        )
    }
  }
}

/* ---------- sharing (the platform's content) ---------- */

/** Who an item reaches: everyone, chosen colleges and teachers, or the owner only. */
export async function getSharing(kind: ShareKind, id: string) {
  const rows = await getDb()
    .select({ orgId: contentShares.orgId, userId: contentShares.userId, email: users.email })
    .from(contentShares)
    .leftJoin(users, eq(contentShares.userId, users.id))
    .where(and(eq(contentShares.itemType, kind), eq(contentShares.itemId, id)))
  return {
    orgIds: rows.flatMap((r) => (r.orgId ? [r.orgId] : [])),
    emails: rows.flatMap((r) => (r.email ? [r.email] : [])),
  }
}

/**
 * Sets how far some of the platform's items reach. `selected` takes the colleges and
 * teachers given; the others clear them.
 */
export async function setSharing(
  actor: User,
  items: { kind: ShareKind; id: string }[],
  input: { sharing: Sharing; orgIds: string[]; emails: string[] }
) {
  const db = getDb()
  for (const kind of ["problem", "question", "course", "template"] as const) {
    const ids = items.filter((i) => i.kind === kind).map((i) => i.id)
    if (ids.length === 0) continue
    const table = tableOf(kind)
    const own = await db
      .select({ id: table.id })
      .from(table)
      .where(and(inArray(table.id, ids), isNull(table.orgId)))
    if (own.length !== ids.length) {
      throw new ApiError(400, "not_platform", "Only the platform's own content is shared from here.")
    }
  }
  const people = input.emails.length
    ? await db
        .select({ id: users.id, email: users.email })
        .from(users)
        .where(inArray(users.email, input.emails.map((e) => e.toLowerCase())))
    : []
  const missing = input.emails.filter((e) => !people.some((p) => p.email === e.toLowerCase()))
  if (missing.length) {
    throw new ApiError(400, "unknown_person", `No account for ${missing.join(", ")}.`)
  }
  await db.transaction(async (tx) => {
    for (const item of items) {
      const table = tableOf(item.kind)
      // Who it reaches isn't an edit: open editors keep their version.
      await tx
        .update(table)
        .set({ sharing: input.sharing, updatedAt: sql.sql`${table.updatedAt}` })
        .where(eq(table.id, item.id))
      await tx
        .delete(contentShares)
        .where(and(eq(contentShares.itemType, item.kind), eq(contentShares.itemId, item.id)))
      if (input.sharing !== "selected") continue
      const rows = [
        ...input.orgIds.map((orgId) => ({ orgId, userId: null })),
        ...people.map((p) => ({ orgId: null, userId: p.id })),
      ]
      if (rows.length) {
        await tx.insert(contentShares).values(
          rows.map((r) => ({ ...r, itemType: item.kind, itemId: item.id, createdBy: actor.id }))
        )
      }
    }
  })
}

/* ---------- copying into a college's library ---------- */

/**
 * A college's own copy of an item it can use, to adapt. The copy remembers where it came
 * from, stays the college's (not shared), and starts as a draft for problems.
 */
export async function copyToLibrary(
  orgId: string,
  items: { kind: Kind; id: string }[],
  userId?: string
) {
  const db = getDb()
  const created: { kind: Kind; id: string; title: string }[] = []
  for (const item of items) {
    const usable = await usableIds(item.kind, [item.id], orgId, userId)
    if (!usable.has(item.id)) throw notFound("Not found")
    if (item.kind === "question") {
      const [q] = await db.select().from(questions).where(eq(questions.id, item.id))
      if (!q || q.orgId === orgId) continue
      const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = q
      const [copy] = await db
        .insert(questions)
        .values({ ...rest, orgId, sharing: "owner", copiedFrom: q.id })
        .returning()
      created.push({ kind: "question", id: copy!.id, title: copy!.title })
      continue
    }
    const [p] = await db.select().from(problems).where(eq(problems.id, item.id))
    if (!p || p.orgId === orgId) continue
    const [tests, tagNames, taken] = await Promise.all([
      db.select().from(testCases).where(eq(testCases.problemId, p.id)).orderBy(asc(testCases.position)),
      db
        .select({ name: tags.name })
        .from(problemTags)
        .innerJoin(tags, eq(problemTags.tagId, tags.id))
        .where(eq(problemTags.problemId, p.id)),
      db.select({ slug: problems.slug }).from(problems).where(sql.like(problems.slug, `${p.slug}%`)),
    ])
    // Former addresses too: they still lead to their problem (problems/slugs.ts).
    const used = new Set([...taken.map((t) => t.slug), ...(await formerSlugsLike([p.slug]))])
    let slug = `${p.slug}-copy`.slice(0, 60)
    for (let n = 2; used.has(slug); n++) slug = `${p.slug.slice(0, 54)}-copy-${n}`
    const saved = await saveProblem(
      null,
      {
        slug,
        title: p.title,
        unitId: null,
        level: p.level,
        description: p.description,
        statement: [],
        inputFormat: p.inputFormat,
        outputFormat: p.outputFormat,
        constraints: p.constraints,
        solution: p.solution,
        code: p.code,
        editorial: p.editorial,
        hints: p.hints,
        tags: tagNames.map((t) => t.name),
        timeLimitMs: p.timeLimitMs,
        memoryLimitMb: p.memoryLimitMb,
        allowedLanguages: p.allowedLanguages,
        checker: p.checker ?? null,
        published: false,
        membersOnly: false,
        listed: p.listed,
        tests: tests.map((t) => ({
          input: t.input,
          expected: t.expected,
          isSample: t.isSample,
          points: t.points,
          group: t.group,
        })),
      },
      orgId
    )
    await db
      .update(problems)
      .set({ sharing: "owner", copiedFrom: p.id })
      .where(eq(problems.id, saved.id))
    created.push({ kind: "problem", id: saved.id, title: saved.title })
  }
  return { created }
}
