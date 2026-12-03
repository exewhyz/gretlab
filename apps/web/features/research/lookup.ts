import { fromCrossref, fromOpenAlex, type LookedUp } from "@workspace/judge"

/*
 * A publication by its DOI, from OpenAlex, else Crossref (both free and public). Only the DOI is
 * sent: no person's name, email or anything of the organization's. `OPENALEX_API_URL` and
 * `CROSSREF_API_URL` point tests at a fake; `RESEARCH_LOOKUP=off` turns lookups off.
 */

const TIMEOUT_MS = 5000
const HEADERS = {
  accept: "application/json",
  "user-agent": "GretLab research records (https://gretlab.grettech.com)",
}

async function getJson(url: string) {
  try {
    const res = await fetch(url, {
      headers: HEADERS,
      signal: AbortSignal.timeout(TIMEOUT_MS),
      redirect: "follow",
    })
    if (!res.ok) return { ok: false as const, status: res.status }
    return { ok: true as const, json: (await res.json()) as unknown }
  } catch {
    return { ok: false as const, status: 0 }
  }
}

export const lookupsOn = () => process.env.RESEARCH_LOOKUP !== "off"

/**
 * The publication a DOI names: `found` with its fields, `missing` when neither service knows it,
 * or `unavailable` when neither answered (the form is then filled by hand).
 */
export async function lookupDoi(
  doi: string
): Promise<
  | { result: "found"; work: LookedUp; from: "openalex" | "crossref" }
  | { result: "missing" | "unavailable" }
> {
  if (!lookupsOn()) return { result: "unavailable" }
  const openalex = (
    process.env.OPENALEX_API_URL ?? "https://api.openalex.org"
  ).replace(/\/+$/, "")
  const crossref = (
    process.env.CROSSREF_API_URL ?? "https://api.crossref.org"
  ).replace(/\/+$/, "")
  const a = await getJson(`${openalex}/works/doi:${encodeURIComponent(doi)}`)
  if (a.ok) {
    const work = fromOpenAlex(a.json)
    if (work) return { result: "found", work, from: "openalex" }
  }
  const c = await getJson(`${crossref}/works/${encodeURIComponent(doi)}`)
  if (c.ok) {
    const work = fromCrossref((c.json as { message?: unknown }).message)
    if (work) return { result: "found", work, from: "crossref" }
  }
  const missing =
    (!a.ok && a.status === 404) || (!c.ok && c.status === 404) || a.ok || c.ok
  return { result: missing ? "missing" : "unavailable" }
}

/** Just the citation count, for the refresh job; null when neither service answered. */
export async function citationsOf(doi: string) {
  const found = await lookupDoi(doi)
  return found.result === "found" ? found.work.citations : null
}
