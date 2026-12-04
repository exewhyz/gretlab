import { route } from "@/lib/api/route"
import { alumniFigures } from "@/features/alumni/figures"

/** The alumni office's figures. */
export const GET = route({ access: "user" }, ({ user, params }) =>
  alumniFigures(params.slug ?? "", user)
)
