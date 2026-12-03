import {
  getDb,
  orgMembers,
  researchAuthors,
  researchOutputs,
  sql,
  users,
  type User,
} from "@workspace/db"
import { normalizeDoi, RESEARCH_KIND_LABEL } from "@workspace/judge"
import { z } from "zod"

import {
  canAnywhere,
  canFor,
  orgContext,
  writeAudit,
  type OrgContext,
} from "@/features/orgs/server"
import { ApiError, notFound } from "@/lib/api/route"
import { likeTerm } from "@/lib/api/paging"

import { lookupDoi } from "./lookup"
import type { OutputInput } from "./schemas"

/*
 * Research records (the owner's decisions, 3 December 2026; packages/judge/src/research.ts for
 * the rules): faculty add their own publications, patents, projects, consultancy and PhD
 * scholars; the research cell verifies them (./review.ts); verified ones feed NIRF and NAAC.
 * A record is shared by the organization's people on it (research_authors), so a paper with
 * three of its teachers is one record, seen by all three.
 */

const { and, asc, desc, eq, sql: raw } = { ...sql, sql: sql.sql }

/** An organization with Research on, and what this person may do there. */
export async function researchContext(slug: string, user: User) {
  const ctx = await orgContext(slug, user)
  if (!ctx.modules.has("research"))
    throw notFound("Research records aren't switched on here.")
  const verify = canFor(ctx, "research.verify", [])
  return {
    ctx,
    can: {
      /** Teachers add their own records. */
      own: canAnywhere(ctx, "teaching.log") || verify,
      verify,
      view: verify || canFor(ctx, "research.view", []),
    },
  }
}

async function needOwn(slug: string, user: User) {
  const r = await researchContext(slug, user)
  if (!r.can.own)
    throw new ApiError(
      403,
      "forbidden",
      "Research records are for the organization's teachers."
    )
  return r
}

/** Every in-house person on some records, by record. */
export async function peopleOn(ids: string[]) {
  if (ids.length === 0) return new Map<string, { id: string; name: string }[]>()
  const rows = await getDb()
    .select({
      outputId: researchAuthors.outputId,
      id: users.id,
      name: users.name,
      email: users.email,
    })
    .from(researchAuthors)
    .innerJoin(users, eq(users.id, researchAuthors.userId))
    .where(sql.inArray(researchAuthors.outputId, ids))
    .orderBy(asc(researchAuthors.position))
  const out = new Map<string, { id: string; name: string }[]>()
  for (const r of rows)
    out.set(r.outputId, [
      ...(out.get(r.outputId) ?? []),
      { id: r.id, name: r.name ?? r.email },
    ])
  return out
}

/** A teacher's own records (those they're on), newest first, with who else is on each. */
export async function myResearch(slug: string, user: User) {
  const { ctx, can } = await needOwn(slug, user)
  const rows = await getDb()
    .select()
    .from(researchOutputs)
    .where(
      and(
        eq(researchOutputs.orgId, ctx.org.id),
        raw`exists (select 1 from ${researchAuthors} a where a.output_id = ${researchOutputs.id}
          and a.user_id = ${user.id})`
      )
    )
    .orderBy(desc(researchOutputs.year), desc(researchOutputs.createdAt))
  const people = await peopleOn(rows.map((r) => r.id))
  return {
    can,
    /** Who's reading, so the form leaves them out of "colleagues on it". */
    me: user.id,
    records: rows.map((r) => ({
      ...r,
      kindLabel: RESEARCH_KIND_LABEL[r.kind],
      people: people.get(r.id) ?? [],
      mine: r.createdBy === user.id,
    })),
  }
}

/** The organization's teachers, for choosing co-authors (20 at a time, by name or email). */
export async function researchPeople(slug: string, user: User, q: string) {
  const { ctx } = await needOwn(slug, user)
  return getDb()
    .select({ id: users.id, name: users.name, email: users.email })
    .from(orgMembers)
    .innerJoin(users, eq(users.id, orgMembers.userId))
    .where(
      and(
        eq(orgMembers.orgId, ctx.org.id),
        eq(orgMembers.status, "active"),
        raw`exists (select 1 from role_assignments ra join org_roles r on r.id = ra.role_id
          where ra.org_id = ${ctx.org.id} and ra.user_id = ${users.id}
            and (r.system_key = 'teacher' or (r.system_key is null and r.permissions ? 'teaching.log')))`,
        q.trim()
          ? raw`(${users.name} ilike ${likeTerm(q)} or ${users.email} ilike ${likeTerm(q)})`
          : undefined
      )
    )
    .orderBy(asc(users.name))
    .limit(20)
}

/** A record of this organization this person may change: theirs, or any for the research cell. */
async function editable(
  ctx: OrgContext,
  user: User,
  id: string,
  verify: boolean
) {
  if (!z.uuid().safeParse(id).success) throw notFound("Record not found")
  const [row] = await getDb()
    .select()
    .from(researchOutputs)
    .where(
      and(eq(researchOutputs.id, id), eq(researchOutputs.orgId, ctx.org.id))
    )
  if (!row) throw notFound("Record not found")
  if (verify) return row
  const [on] = await getDb()
    .select({ userId: researchAuthors.userId })
    .from(researchAuthors)
    .where(
      and(eq(researchAuthors.outputId, id), eq(researchAuthors.userId, user.id))
    )
  if (!on) throw notFound("Record not found")
  return row
}

/** Co-authors must be the organization's active members. */
async function checkPeople(ctx: OrgContext, ids: string[]) {
  if (ids.length === 0) return
  const found = await getDb()
    .select({ id: orgMembers.userId })
    .from(orgMembers)
    .where(
      and(
        eq(orgMembers.orgId, ctx.org.id),
        eq(orgMembers.status, "active"),
        sql.inArray(orgMembers.userId, ids)
      )
    )
  if (found.length !== new Set(ids).size)
    throw new ApiError(400, "bad_coauthor", "Co-authors must be members here.")
}

const duplicate = (error: unknown) =>
  (error as { code?: string; cause?: { code?: string } })?.code === "23505" ||
  (error as { cause?: { code?: string } })?.cause?.code === "23505"

/**
 * Adds a record (id null) or changes one. A teacher's change to a verified record sends it back
 * to the research cell; the research cell's changes keep its status.
 */
export async function saveOutput(
  slug: string,
  user: User,
  id: string | null,
  input: OutputInput
) {
  const { ctx, can } = await needOwn(slug, user)
  const before = id ? await editable(ctx, user, id, can.verify) : null
  const doi = "doi" in input && input.doi ? normalizeDoi(input.doi) : null
  // The research cell may save a record it isn't on; anyone else is on what they save.
  const people = [
    ...new Set([
      ...(before && can.verify ? [] : [user.id]),
      ...input.coAuthors,
    ]),
  ]
  await checkPeople(ctx, people)
  const values = {
    kind: input.kind,
    title: input.title,
    year: input.year,
    doi,
    venue: "venue" in input ? input.venue : "",
    issn: "issn" in input ? input.issn : "",
    isbn: "isbn" in input ? input.isbn : "",
    indexed: "indexed" in input ? input.indexed : [],
    authors: "authors" in input ? input.authors : [],
    details: input.details as Record<string, unknown>,
    evidence: input.evidence,
    updatedAt: new Date(),
    ...(before && !can.verify && before.status !== "submitted"
      ? { status: "submitted" as const, verifiedBy: null, verifiedAt: null }
      : {}),
  }
  try {
    const row = await getDb().transaction(async (tx) => {
      const [saved] = before
        ? await tx
            .update(researchOutputs)
            .set(values)
            .where(eq(researchOutputs.id, before.id))
            .returning()
        : await tx
            .insert(researchOutputs)
            .values({ ...values, orgId: ctx.org.id, createdBy: user.id })
            .returning()
      // The people on it, in order; the research cell's edit keeps those already there.
      const keep =
        before && can.verify
          ? (
              await tx
                .select({ userId: researchAuthors.userId })
                .from(researchAuthors)
                .where(eq(researchAuthors.outputId, saved!.id))
                .orderBy(asc(researchAuthors.position))
            ).map((a) => a.userId)
          : []
      const all = [...new Set([...keep, ...people])]
      await tx
        .delete(researchAuthors)
        .where(eq(researchAuthors.outputId, saved!.id))
      if (all.length)
        await tx
          .insert(researchAuthors)
          .values(
            all.map((userId, position) => ({
              outputId: saved!.id,
              userId,
              position,
            }))
          )
      return saved!
    })
    await writeAudit(
      ctx,
      "research.record",
      `${before ? "Changed" : "Added"} ${RESEARCH_KIND_LABEL[input.kind].toLowerCase()}: ${input.title.slice(0, 120)}`
    )
    return row
  } catch (error) {
    if (duplicate(error))
      throw new ApiError(
        409,
        "duplicate_doi",
        "A record with this DOI is already here; ask its author to add you as a co-author."
      )
    throw error
  }
}

/** Deletes a record: its author while it isn't verified, or the research cell. */
export async function deleteOutput(slug: string, user: User, id: string) {
  const { ctx, can } = await needOwn(slug, user)
  const row = await editable(ctx, user, id, can.verify)
  if (!can.verify && row.status === "verified")
    throw new ApiError(
      409,
      "verified",
      "A verified record is removed by the research cell."
    )
  await getDb().delete(researchOutputs).where(eq(researchOutputs.id, row.id))
  await writeAudit(
    ctx,
    "research.record",
    `Deleted ${RESEARCH_KIND_LABEL[row.kind].toLowerCase()}: ${row.title.slice(0, 120)}`
  )
  return { ok: true }
}

/** Looks a DOI up for the form; says if the organization already has it. */
export async function lookupForForm(slug: string, user: User, raw: string) {
  const { ctx } = await needOwn(slug, user)
  const doi = normalizeDoi(raw)
  if (!doi)
    throw new ApiError(400, "bad_doi", "Not a DOI (like 10.1145/3368089).")
  const [existing] = await getDb()
    .select({ id: researchOutputs.id, title: researchOutputs.title })
    .from(researchOutputs)
    .where(
      and(eq(researchOutputs.orgId, ctx.org.id), eq(researchOutputs.doi, doi))
    )
  const found = await lookupDoi(doi)
  return { doi, existing: existing ?? null, ...found }
}
