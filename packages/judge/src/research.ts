/**
 * Research records (the owner's decisions, 3 December 2026): faculty enter their publications,
 * patents, projects, consultancy and PhD scholars; a research cell verifies them; the verified
 * ones feed NIRF's research score and NAAC's criterion 3. A publication can be looked up by its
 * DOI from OpenAlex or Crossref. These are the pure parts. Unit-tested.
 */

export const RESEARCH_KINDS = [
  "journal",
  "conference",
  "book",
  "chapter",
  "patent",
  "project",
  "consultancy",
  "phd",
] as const
export type ResearchKind = (typeof RESEARCH_KINDS)[number]

export const RESEARCH_KIND_LABEL: Record<ResearchKind, string> = {
  journal: "Journal article",
  conference: "Conference paper",
  book: "Book",
  chapter: "Book chapter",
  patent: "Patent",
  project: "Funded project",
  consultancy: "Consultancy",
  phd: "PhD scholar",
}

/** Kinds a DOI can be looked up for. */
export const PUBLICATION_KINDS: readonly ResearchKind[] = [
  "journal",
  "conference",
  "book",
  "chapter",
]

export const RESEARCH_INDEXES = ["scopus", "wos", "ugc_care"] as const
export const RESEARCH_INDEX_LABEL: Record<
  (typeof RESEARCH_INDEXES)[number],
  string
> = {
  scopus: "Scopus",
  wos: "Web of Science",
  ugc_care: "UGC CARE",
}

/**
 * A DOI as typed or pasted ("https://doi.org/10.1/X", "doi:10.1/x"), as its bare lower-case
 * form, or null if it isn't one (a prefix of 10. and at least four digits, a slash, a suffix).
 */
export function normalizeDoi(input: string) {
  const v = input
    .trim()
    .replace(/^(https?:\/\/)?(dx\.)?doi\.org\//i, "")
    .replace(/^doi:\s*/i, "")
    .toLowerCase()
  return /^10\.\d{4,9}\/\S+$/.test(v) ? v : null
}

/** The Indian financial year (April to March) a day falls in: "2025-26". */
export function financialYearOf(day: string) {
  const [y, m] = day.split("-").map(Number) as [number, number]
  const start = m >= 4 ? y : y - 1
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`
}

/** The last `count` completed financial years before the one `today` is in, oldest first. */
export function previousFinancialYears(today: string, count: number) {
  const current = Number(financialYearOf(today).slice(0, 4))
  return Array.from({ length: count }, (_, i) => {
    const start = current - count + i
    return `${start}-${String((start + 1) % 100).padStart(2, "0")}`
  })
}

/** Money received (rupees, by financial year) within some years; nothing negative counts. */
export function receivedIn(received: Record<string, number>, years: string[]) {
  return years.reduce((sum, y) => {
    const v = received[y]
    return sum + (typeof v === "number" && v > 0 ? v : 0)
  }, 0)
}

export interface LookedUp {
  doi: string
  title: string
  year: number | null
  kind: ResearchKind
  venue: string
  issn: string
  isbn: string
  authors: string[]
  citations: number
}

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "")

/** What a publication type (Crossref's names, which OpenAlex also gives) is as a record. */
function kindOf(type: string, sourceType = ""): ResearchKind {
  if (type === "proceedings-article" || sourceType === "conference")
    return "conference"
  if (
    type === "book-chapter" ||
    type === "book-section" ||
    type === "book-part"
  )
    return "chapter"
  if (["book", "monograph", "edited-book", "reference-book"].includes(type))
    return "book"
  return "journal"
}

/** An OpenAlex work (api.openalex.org/works/doi:…) as a record's fields; null if it isn't one. */
export function fromOpenAlex(work: unknown): LookedUp | null {
  const w = work as {
    doi?: unknown
    title?: unknown
    display_name?: unknown
    publication_year?: unknown
    type?: unknown
    type_crossref?: unknown
    primary_location?: {
      source?: {
        display_name?: unknown
        issn_l?: unknown
        issn?: unknown
        type?: unknown
      } | null
    } | null
    authorships?: { author?: { display_name?: unknown } }[]
    cited_by_count?: unknown
  } | null
  const doi = normalizeDoi(str(w?.doi))
  const title = str(w?.title) || str(w?.display_name)
  if (!w || !doi || !title) return null
  const source = w.primary_location?.source ?? null
  const issn =
    str(source?.issn_l) ||
    (Array.isArray(source?.issn) ? str(source.issn[0]) : "")
  return {
    doi,
    title,
    year: typeof w.publication_year === "number" ? w.publication_year : null,
    kind: kindOf(
      str(w.type_crossref) ||
        (str(w.type) === "article" ? "journal-article" : str(w.type)),
      str(source?.type)
    ),
    venue: str(source?.display_name),
    issn,
    isbn: "",
    authors: (w.authorships ?? [])
      .map((a) => str(a.author?.display_name))
      .filter(Boolean),
    citations: typeof w.cited_by_count === "number" ? w.cited_by_count : 0,
  }
}

/** A Crossref work (api.crossref.org/works/…, its `message`) as a record's fields. */
export function fromCrossref(message: unknown): LookedUp | null {
  const m = message as {
    DOI?: unknown
    type?: unknown
    title?: unknown
    "container-title"?: unknown
    ISBN?: unknown
    ISSN?: unknown
    issued?: { "date-parts"?: unknown }
    author?: { given?: unknown; family?: unknown; name?: unknown }[]
    "is-referenced-by-count"?: unknown
  } | null
  const doi = normalizeDoi(str(m?.DOI))
  const title = Array.isArray(m?.title) ? str(m.title[0]) : ""
  if (!m || !doi || !title) return null
  const parts = m.issued?.["date-parts"]
  const year =
    Array.isArray(parts) &&
    Array.isArray(parts[0]) &&
    typeof parts[0][0] === "number"
      ? (parts[0][0] as number)
      : null
  const first = (v: unknown) => (Array.isArray(v) ? str(v[0]) : "")
  return {
    doi,
    title,
    year,
    kind: kindOf(str(m.type)),
    venue: first(m["container-title"]),
    issn: first(m.ISSN),
    isbn: first(m.ISBN),
    authors: (m.author ?? [])
      .map(
        (a) =>
          str(a.name) || [str(a.given), str(a.family)].filter(Boolean).join(" ")
      )
      .filter(Boolean),
    citations:
      typeof m["is-referenced-by-count"] === "number"
        ? m["is-referenced-by-count"]
        : 0,
  }
}
