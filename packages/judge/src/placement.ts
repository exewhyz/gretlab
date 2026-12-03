/**
 * The placement cell (the owner's decisions, 3 December 2026): the placement office runs drives,
 * students apply when eligible, rounds (a GretLab contest for coding, or recorded by the office)
 * shortlist them, and the last round's selected get offers. Pure and unit-tested.
 */

/** Who a drive is for, and what it pays (lakh a year). */
export interface DriveBars {
  /** Classes (groups) it's for; none: everyone. */
  groupIds: string[]
  passingYear: number | null
  minCgpa: number | null
  maxBacklogs: number | null
  ctc: number
}

/** A student as eligibility sees them. `groupIds` include the groups above theirs. */
export interface Standing {
  groupIds: string[]
  passingYear: number | null
  cgpa: number | null
  backlogs: number | null
  optedOut: boolean
  /** Their best offer still standing (offered or accepted), lakh a year. */
  bestOfferCtc: number | null
}

export interface PlacementSettings {
  /** "one": once placed, only dream drives; "unlimited": no limit. */
  mode: "one" | "unlimited"
  /** A dream drive pays at least this multiple of the best offer. */
  dreamMultiple: number
}

export const DEFAULT_PLACEMENT_SETTINGS: PlacementSettings = {
  mode: "one",
  dreamMultiple: 1.5,
}

/** The organization's placement settings (module_settings.placement), with defaults. */
export function readPlacementSettings(
  moduleSettings: unknown
): PlacementSettings {
  const raw = (
    moduleSettings as { placement?: Partial<PlacementSettings> } | null
  )?.placement
  return {
    mode:
      raw?.mode === "unlimited" || raw?.mode === "one"
        ? raw.mode
        : DEFAULT_PLACEMENT_SETTINGS.mode,
    dreamMultiple:
      typeof raw?.dreamMultiple === "number" &&
      raw.dreamMultiple >= 1 &&
      raw.dreamMultiple <= 10
        ? raw.dreamMultiple
        : DEFAULT_PLACEMENT_SETTINGS.dreamMultiple,
  }
}

/** "₹12.0 LPA", "₹4.25 LPA". */
export function lakh(value: number) {
  const fixed = Number.isInteger(Math.round(value * 100) / 10)
    ? value.toFixed(1)
    : value.toFixed(2)
  return `₹${fixed} LPA`
}

/** Whether a student may apply to a drive, and every reason they may not. */
export function driveEligibility(
  drive: DriveBars,
  student: Standing,
  settings: PlacementSettings
) {
  const reasons: string[] = []
  if (student.optedOut) reasons.push("You've opted out of placements.")
  if (
    drive.groupIds.length > 0 &&
    !drive.groupIds.some((g) => student.groupIds.includes(g))
  )
    reasons.push("Not for your class.")
  if (drive.passingYear !== null && student.passingYear !== drive.passingYear)
    reasons.push(`For the class of ${drive.passingYear}.`)
  if (drive.minCgpa !== null) {
    if (student.cgpa === null)
      reasons.push(
        `Needs a CGPA of ${drive.minCgpa.toFixed(1)}; you have none on record yet.`
      )
    else if (student.cgpa < drive.minCgpa)
      reasons.push(
        `Needs a CGPA of ${drive.minCgpa.toFixed(1)} (yours: ${student.cgpa.toFixed(2)}).`
      )
  }
  if (drive.maxBacklogs !== null && (student.backlogs ?? 0) > drive.maxBacklogs)
    reasons.push(
      `At most ${drive.maxBacklogs} backlogs (you have ${student.backlogs}).`
    )
  if (settings.mode === "one" && student.bestOfferCtc !== null) {
    const dream =
      Math.round(student.bestOfferCtc * settings.dreamMultiple * 100) / 100
    if (drive.ctc < dream)
      reasons.push(
        `You're placed: only drives of ${lakh(dream)} or more (${settings.dreamMultiple}× your best offer).`
      )
  }
  return { eligible: reasons.length === 0, reasons }
}

export const PLACEMENT_STATUSES = [
  "in_process",
  "not_selected",
  "selected",
  "offered",
  "accepted",
  "declined",
  "withdrawn",
] as const
export type PlacementStatus = (typeof PLACEMENT_STATUSES)[number]
export type PlacementAction =
  "advance" | "reject" | "withdraw" | "offer" | "accept" | "decline"

/**
 * Where an application goes. `round` is the round it's in (0 first); advancing past the last
 * round (or on a drive with none) selects it.
 */
export function placementNext(
  from: PlacementStatus,
  action: PlacementAction,
  at: { round: number; rounds: number }
):
  | { ok: true; status: PlacementStatus; round: number }
  | { ok: false; problem: string } {
  const go = (status: PlacementStatus, round = at.round) => ({
    ok: true as const,
    status,
    round,
  })
  if (from === "in_process") {
    if (action === "advance")
      return at.round + 1 < at.rounds
        ? go("in_process", at.round + 1)
        : go("selected")
    if (action === "reject") return go("not_selected")
    if (action === "withdraw") return go("withdrawn")
  }
  if (from === "selected" && action === "offer") return go("offered")
  if (from === "selected" && action === "reject") return go("not_selected")
  if (from === "offered" && action === "accept") return go("accepted")
  if (from === "offered" && action === "decline") return go("declined")
  return { ok: false, problem: "That can't be done to this application now." }
}

/**
 * Who moves on from a scored round: at least `minScore`, and within the top `top` (everyone
 * tied with the last place taken comes too). Without either, everyone with a score. No score
 * (didn't take it) never moves on.
 */
export function cutoff(
  scores: { id: string; score: number | null }[],
  rule: { minScore: number | null; top: number | null }
) {
  const scored = scores.filter(
    (s): s is { id: string; score: number } => s.score !== null
  )
  let kept =
    rule.minScore === null
      ? scored
      : scored.filter((s) => s.score >= rule.minScore!)
  if (rule.top !== null) {
    const sorted = [...scored].sort((a, b) => b.score - a.score)
    if (rule.top <= 0) return new Set<string>()
    const bar = sorted[Math.min(rule.top, sorted.length) - 1]?.score
    kept = bar === undefined ? [] : kept.filter((s) => s.score >= bar)
  }
  return new Set(kept.map((s) => s.id))
}

const round1 = (n: number) => Math.round(n * 10) / 10

/**
 * The placement record for a set of students: who was eligible, who's placed (an offer standing),
 * how many offers, and the highest, median and average of each placed student's best package.
 */
export function placementFigures(
  students: { eligible: boolean; offers: number[] }[]
) {
  const eligible = students.filter((s) => s.eligible).length
  const best = students
    .filter((s) => s.offers.length > 0)
    .map((s) => Math.max(...s.offers))
    .sort((a, b) => a - b)
  const median =
    best.length === 0
      ? null
      : best.length % 2
        ? best[(best.length - 1) / 2]!
        : (best[best.length / 2 - 1]! + best[best.length / 2]!) / 2
  return {
    eligible,
    placed: best.length,
    placedPercent: eligible > 0 ? round1((best.length / eligible) * 100) : null,
    offers: students.reduce((n, s) => n + s.offers.length, 0),
    highest: best.length ? best[best.length - 1]! : null,
    median: median === null ? null : Math.round(median * 100) / 100,
    average: best.length
      ? Math.round((best.reduce((a, b) => a + b, 0) / best.length) * 100) / 100
      : null,
  }
}

/**
 * Who cleared a recorded round, pasted or from a CSV: admission numbers or emails, any number
 * to a line, split by commas, tabs or spaces; quotes dropped, compared in lower case, each once.
 * A first line that names its column ("admission no", "email") is a header and skipped.
 */
export function readClearedList(text: string) {
  const lines = text.split(/\r?\n/)
  const header = /^\s*"?(admission|adm\.?|email|e-mail|roll)\b/i.test(
    lines.find((l) => l.trim() !== "") ?? ""
  )
  const seen = new Set<string>()
  const keys: string[] = []
  let first = true
  for (const line of lines) {
    if (line.trim() === "") continue
    if (first && header) {
      first = false
      continue
    }
    first = false
    for (const raw of line.split(/[,\t;]+|\s+/)) {
      const key = raw
        .replace(/^["']+|["']+$/g, "")
        .trim()
        .toLowerCase()
      if (key && !seen.has(key)) {
        seen.add(key)
        keys.push(key)
      }
    }
  }
  return { keys, header }
}
