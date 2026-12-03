import type { Metadata } from "next"

import { PayrollRulesAdmin } from "@/features/payroll/components/rules-admin"

export const metadata: Metadata = { title: "Payroll rules" }

export default function Page() {
  return <PayrollRulesAdmin />
}
