import { getDb, jobFiles, jobRows, sql, uploads, users } from "@workspace/db"

/*
 * What each kind of job does, one step at a time (features/jobs/server.ts runs them). A step
 * works on about STEP rows, writes them in the transaction it's given, and says where the next
 * step starts. Steps must be safe to run again: a step that fails or is cut off is rolled back
 * whole, and the job carries on from the last saved cursor.
 */

type Db = ReturnType<typeof getDb>
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0]

export interface JobRow {
  id: string
  kind: string
  orgId: string | null
  createdBy: string | null
  input: Record<string, unknown>
  cursor: unknown
  progress: number
  total: number | null
  attempts: number
}

export interface StepOut {
  cursor: unknown
  progress: number
  total?: number | null
  done: boolean
  result?: { summary: string; lines?: string[] }
}

export interface JobKind {
  /** What people read while it runs ("Gradebook export"). */
  label: string
  /**
   * How long one step may hold the job, when longer than the usual minute: an import checks and
   * writes a whole file in one step. Nobody else takes the job while a step holds it.
   */
  leaseMs?: number
  step: (tx: Tx, job: JobRow) => Promise<StepOut>
}

/** Rows a step writes. */
export const STEP = 1_000
/**
 * Rows an export step reads: more, since an export only reads and each step's fixed cost
 * (finding the class, the assignment) is most of the time; still seconds, well inside a lease.
 */
export const EXPORT_STEP = 5_000
/** Images a step of the move copies (each up to 2 MB). */
const MOVE_STEP = 200

/** A file's first part, or more of it. */
export async function writeFile(
  tx: Tx,
  jobId: string,
  part: { name: string; contentType: string } & (
    | { text: string; bytes?: undefined }
    | { bytes: Uint8Array; text?: undefined }
  ),
  first: boolean
) {
  const bytes = part.bytes
    ? Buffer.from(part.bytes)
    : Buffer.from(part.text, "utf8")
  if (first) {
    await tx
      .insert(jobFiles)
      .values({
        jobId,
        name: part.name,
        contentType: part.contentType,
        data: bytes,
      })
      .onConflictDoUpdate({
        target: jobFiles.jobId,
        set: {
          name: part.name,
          contentType: part.contentType,
          data: bytes,
          createdAt: new Date(),
        },
      })
  } else {
    await tx.execute(
      sql.sql`update job_files set data = data || ${bytes} where job_id = ${jobId}`
    )
  }
}

export const KINDS = {
  /** An assignment's gradebook as CSV, the same file as the instant download, for any size. */
  "gradebook.csv": {
    label: "Gradebook export",
    async step(tx, job) {
      const input = job.input as {
        assignmentId: string
        scope: "all" | string[]
      }
      const offset = (job.cursor as { offset?: number } | null)?.offset ?? 0
      // Loaded when it runs: feature modules start jobs, so importing them here would loop.
      const { gradebookCsvPart } =
        await import("@/features/assignments/gradebook-server")
      const part = await gradebookCsvPart(
        input.assignmentId,
        job.orgId,
        input.scope === "all" ? "all" : new Set(input.scope),
        offset,
        EXPORT_STEP
      )
      await writeFile(
        tx,
        job.id,
        {
          name: part.filename,
          contentType: "text/csv; charset=utf-8",
          text: part.text,
        },
        offset === 0
      )
      const done = part.next >= part.total
      return {
        cursor: { offset: part.next },
        progress: part.next,
        total: part.total,
        done,
        result: done
          ? {
              summary: `${part.total} ${part.total === 1 ? "student" : "students"} exported.`,
            }
          : undefined,
      }
    },
  },
  /**
   * Reports' student table as CSV, every student, in the on-screen table's order. Each step is
   * checked as the person who started it, so taking away their access stops the export.
   */
  "reports.csv": {
    label: "Reports export",
    async step(tx, job) {
      const input = job.input as { slug: string; groupId: string | null }
      const page = (job.cursor as { page?: number } | null)?.page ?? 1
      const { orgReportCsvPart } = await import("@/features/teaching/server")
      const part = await orgReportCsvPart(
        input.slug,
        await starter(job),
        input.groupId,
        page,
        EXPORT_STEP
      )
      await writeFile(
        tx,
        job.id,
        {
          name: `${input.slug}-students.csv`,
          contentType: "text/csv; charset=utf-8",
          text: part.text,
        },
        page === 1
      )
      return {
        cursor: { page: page + 1 },
        progress: part.exported,
        total: part.total,
        done: part.done,
        result: part.done
          ? {
              summary: `${part.total} ${part.total === 1 ? "student" : "students"} exported.`,
            }
          : undefined,
      }
    },
  },
  /**
   * A placement drive's applicants as CSV for the recruiter (features/placements/record.ts),
   * 200 at a time: each one's standing reads their results. Checked as the person exporting at
   * every step.
   */
  "placements.csv": {
    label: "Applicants export",
    async step(tx, job) {
      const input = job.input as {
        slug: string
        driveId: string
        query: {
          round?: number
          status?:
            | "in_process"
            | "selected"
            | "offered"
            | "accepted"
            | "declined"
            | "not_selected"
            | "withdrawn"
          phone: boolean
        }
      }
      const offset = (job.cursor as { offset?: number } | null)?.offset ?? 0
      const { driveExportPart, EXPORT_PART } =
        await import("@/features/placements/record")
      const part = await driveExportPart(
        input.slug,
        await starter(job),
        input.driveId,
        input.query,
        offset,
        EXPORT_PART
      )
      await writeFile(
        tx,
        job.id,
        {
          name: part.filename,
          contentType: "text/csv; charset=utf-8",
          text: part.text,
        },
        offset === 0
      )
      const done = part.next >= part.total
      return {
        cursor: { offset: part.next },
        progress: part.next,
        total: part.total,
        done,
        result: done
          ? {
              summary: `${part.total} ${part.total === 1 ? "applicant" : "applicants"} exported.`,
            }
          : undefined,
      }
    },
  },
  /**
   * A month's payroll (features/payroll/runs.ts), 100 staff a step in id order; the last step
   * drops lines for anyone no longer paid, adds up the totals and marks the month prepared.
   */
  "payroll.prepare": {
    label: "Preparing payroll",
    leaseMs: 3 * 60_000,
    async step(_tx, job) {
      const input = job.input as { runId: string }
      const after =
        (job.cursor as { after?: string | null } | null)?.after ?? null
      if (!job.orgId) throw new Error("Payroll needs an organization")
      const { preparePart } = await import("@/features/payroll/runs")
      const part = await preparePart(job.orgId, input.runId, after)
      const progress = job.progress + part.seen
      return {
        cursor: { after: part.next },
        progress,
        total: Math.max(part.total, progress),
        done: part.done,
        result: part.done
          ? {
              summary: `${progress} ${progress === 1 ? "person" : "people"} prepared.`,
            }
          : undefined,
      }
    },
  },
  /**
   * Research records' citation counts from OpenAlex or Crossref (features/research/citations.ts),
   * 30 DOIs a step; started by the research cell, or weekly by the cron (no starter).
   */
  /**
   * Everyone's fee dues (features/fees/dues.ts), 2,000 students a step in id order; the last step
   * clears rows for students fees no longer reach. Nightly from the cron, and when a plan changes.
   */
  "fees.dues": {
    label: "Working out fee dues",
    leaseMs: 3 * 60_000,
    async step(_tx, job) {
      if (!job.orgId) throw new Error("Fee dues need an organization")
      const cursor = (job.cursor ?? {}) as {
        after?: string | null
        startedAt?: string | null
      }
      const { refreshDuesPart } = await import("@/features/fees/dues")
      const part = await refreshDuesPart(
        job.orgId,
        cursor.after ?? null,
        cursor.startedAt ?? null
      )
      const progress = job.progress + part.seen
      return {
        cursor: { after: part.next, startedAt: part.startedAt },
        progress,
        total: progress,
        done: part.done,
        result: part.done
          ? { summary: `Dues worked out for ${progress} students.` }
          : undefined,
      }
    },
  },
  "research.citations": {
    label: "Refreshing citation counts",
    leaseMs: 3 * 60_000,
    async step(_tx, job) {
      const input = job.input as { minAgeDays?: number }
      const after =
        (job.cursor as { after?: string | null } | null)?.after ?? null
      const updated = (job.cursor as { updated?: number } | null)?.updated ?? 0
      const { refreshCitationsPart } =
        await import("@/features/research/citations")
      if (!job.orgId)
        throw new Error("A citation refresh needs an organization")
      const part = await refreshCitationsPart(
        job.orgId,
        after,
        input.minAgeDays ?? 0
      )
      const progress = job.progress + part.seen
      const total = updated + part.updated
      return {
        cursor: { after: part.next, updated: total },
        progress,
        total: Math.max(part.total, progress),
        done: part.done,
        result: part.done
          ? {
              summary: `${total} citation ${total === 1 ? "count" : "counts"} refreshed.`,
            }
          : undefined,
      }
    },
  },
  /**
   * A year's NIRF and NAAC data as one PDF (features/accreditation/pdf.ts), made as the person
   * who asked, in one step: a handful of counting queries and each class's outcome report.
   */
  "accreditation.pdf": {
    label: "NIRF and NAAC pack",
    leaseMs: 5 * 60_000,
    async step(tx, job) {
      const input = job.input as { slug: string; yearId: string }
      const { packPdf } = await import("@/features/accreditation/pdf")
      const pdf = await packPdf(input.slug, await starter(job), input.yearId)
      await writeFile(
        tx,
        job.id,
        {
          name: pdf.filename,
          contentType: "application/pdf",
          bytes: pdf.bytes,
        },
        true
      )
      return {
        cursor: null,
        progress: 1,
        total: 1,
        done: true,
        result: { summary: "The pack is ready." },
      }
    },
  },
  /**
   * When a placement drive first opens, its eligible students are told, 200 students a step in
   * id order (features/placements/opening.ts); nobody is told twice if a step runs again.
   */
  "placements.notify": {
    label: "Telling eligible students",
    async step(_tx, job) {
      const input = job.input as { slug: string; driveId: string }
      const after =
        (job.cursor as { after?: string | null } | null)?.after ?? null
      const { placementContext, driveIn } =
        await import("@/features/placements/server")
      const { tellEligiblePart } = await import("@/features/placements/opening")
      const { ctx } = await placementContext(input.slug, await starter(job))
      const drive = await driveIn(ctx, input.driveId)
      const told = (job.cursor as { told?: number } | null)?.told ?? 0
      const part = await tellEligiblePart(ctx, drive, after)
      const progress = job.progress + part.seen
      const total = told + part.told
      return {
        cursor: { after: part.next, told: total },
        progress,
        total: Math.max(part.total, progress),
        done: part.done,
        result: part.done
          ? {
              summary: `${total} eligible ${total === 1 ? "student" : "students"} told.`,
            }
          : undefined,
      }
    },
  },
  /**
   * Images kept in the database, copied to R2's public bucket 200 at a time (each step writes
   * the objects, then marks the rows and clears their bytes). Links stay the same: the image's
   * address redirects to wherever it is.
   */
  "uploads.move": {
    label: "Moving images to file storage",
    leaseMs: 5 * 60_000,
    async step(tx, job) {
      const { imageKey, putFile, storageReady } = await import("@/lib/storage")
      if (!storageReady())
        throw new Error("File storage (R2) isn't set up on this server")
      const batch = await tx
        .select({
          id: uploads.id,
          hash: uploads.hash,
          contentType: uploads.contentType,
          data: uploads.data,
        })
        .from(uploads)
        .where(sql.eq(uploads.storedIn, "db"))
        .limit(MOVE_STEP)
      for (const image of batch) {
        if (!image.data) continue
        const key = imageKey(image.hash, image.contentType)
        await putFile(
          "public",
          key,
          new Uint8Array(image.data),
          image.contentType,
          {
            cacheControl: "public, max-age=31536000, immutable",
          }
        )
        await tx
          .update(uploads)
          .set({ storedIn: "r2", key, data: null })
          .where(sql.eq(uploads.id, image.id))
      }
      const [left] = await tx
        .select({ n: sql.count() })
        .from(uploads)
        .where(sql.eq(uploads.storedIn, "db"))
      // Counted after this step's rows were marked, in the same transaction.
      const remaining = Number(left?.n ?? 0)
      const moved = job.progress + batch.length
      const done = batch.length < MOVE_STEP || remaining <= 0
      return {
        cursor: null,
        progress: moved,
        total: moved + Math.max(0, remaining),
        done,
        result: done
          ? {
              summary: `${moved} ${moved === 1 ? "image" : "images"} moved to file storage.`,
            }
          : undefined,
      }
    },
  },
  "members.import": importKind("members.import", "Members import"),
  "students.import": importKind("students.import", "Students import"),
} satisfies Record<string, JobKind>

/** A report as CSV, defused against spreadsheet formulas (as every export here is). */
function reportCsv(
  lines: { line: number; who: string; result: string; note: string }[]
) {
  const field = (value: string | number) => {
    let text = String(value)
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`
    return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
  }
  return (
    "\ufeff" +
    [
      ["Line", "Who", "Result", "Note"],
      ...lines.map((l) => [l.line, l.who, l.result, l.note]),
    ]
      .map((r) => r.map(field).join(","))
      .join("\r\n") +
    "\r\n"
  )
}

/**
 * An import (features/jobs/imports): the whole file in one step, as the instant import does it,
 * as the person who started it. Checking reports what would happen; adding writes it and drops
 * the uploaded rows. The full report becomes the job's file; the problems (500 at most) and the
 * figures go in its result.
 */
function importKind(
  kind: "members.import" | "students.import",
  label: string
): JobKind {
  return {
    label,
    leaseMs: 10 * 60_000,
    async step(tx, job) {
      const input = job.input as {
        slug: string
        createGroups?: boolean
        commit: boolean
      }
      const { rowsOf } = await import("./imports")
      const rows = await rowsOf(job.id)
      const user = await starter(job)
      let lines: { line: number; who: string; result: string; note: string }[]
      let data: Record<string, unknown>
      if (kind === "members.import") {
        const { importMembers } = await import("@/features/orgs/server")
        const { importJobSchema } = await import("@/features/orgs/schemas")
        const out = await importMembers(
          input.slug,
          user,
          importJobSchema.parse({
            rows,
            createGroups: input.createGroups,
            commit: input.commit,
          })
        )
        lines = out.rows.map((r) => ({
          line: r.line,
          who: r.email,
          result: r.action,
          note: r.note,
        }))
        data = { committed: out.committed, counts: out.counts }
      } else {
        const { importStudents, importJobSchema } =
          await import("@/features/records/students-server")
        const out = await importStudents(
          input.slug,
          user,
          importJobSchema.parse({ rows, commit: input.commit })
        )
        lines = out.rows.map((r) => ({
          line: r.line,
          who: r.name,
          result: r.result,
          note: r.note,
        }))
        data = { committed: out.committed, summary: out.summary }
      }
      const problems = lines.filter((l) => l.result === "error")
      await writeFile(
        tx,
        job.id,
        {
          name: `${input.slug}-${kind === "members.import" ? "members" : "students"}-import-report.csv`,
          contentType: "text/csv; charset=utf-8",
          text: reportCsv(lines),
        },
        true
      )
      if (input.commit)
        await tx.delete(jobRows).where(sql.eq(jobRows.jobId, job.id))
      const ok = lines.length - problems.length
      return {
        cursor: null,
        progress: lines.length,
        total: lines.length,
        done: true,
        result: {
          summary: input.commit
            ? `Added ${ok} of ${lines.length} rows${problems.length ? `; ${problems.length} had problems and were left out` : ""}.`
            : `${ok} of ${lines.length} rows can be added${problems.length ? `; ${problems.length} have problems` : ""}.`,
          lines: problems
            .slice(0, 500)
            .map((l) => `Line ${l.line}: ${l.who || "(blank)"}: ${l.note}`),
          data,
        },
      }
    },
  }
}

/** The person who started a job, to check each step as them. */
async function starter(job: JobRow) {
  const [user] = job.createdBy
    ? await getDb().select().from(users).where(sql.eq(users.id, job.createdBy))
    : []
  if (!user || user.disabled)
    throw new Error("The person who started this job can't any more")
  return user
}
