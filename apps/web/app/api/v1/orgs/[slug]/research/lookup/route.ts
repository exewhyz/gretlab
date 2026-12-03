import { route } from "@/lib/api/route"
import { lookupForForm } from "@/features/research/server"

/** A publication by its DOI (?doi=), from OpenAlex or Crossref; only the DOI is sent. */
export const GET = route({ access: "user" }, ({ user, params, query }) =>
  lookupForForm(params.slug ?? "", user, query.get("doi") ?? "")
)
