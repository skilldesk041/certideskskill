import { CheckCircle2, XCircle } from "lucide-react";
import { Container } from "@/components/ui/container";
import { Section } from "@/components/ui/section";
import { SectionHeader } from "@/components/layout/section-header";

const COMPARISON_ROWS = [
  {
    feature: "Student Admission & ID Cards",
    manual: "Paper registers & manual Excel sheets",
    certidesk: "Instant digital profile, auto Student ID & photo",
  },
  {
    feature: "Fee Collection & WhatsApp Receipts",
    manual: "Handwritten receipt books, no dues tracking",
    certidesk: "Month-wise ledger, GST-ready receipts & 1-click WhatsApp",
  },
  {
    feature: "QR-Verified Certificates & Marksheets",
    manual: "Manual Word/CorelDraw editing per student",
    certidesk: "A4 print-ready PDFs with live QR verification",
  },
  {
    feature: "Admission Inquiries & Follow-ups",
    manual: "Lost sticky notes & missed callbacks",
    certidesk: "Built-in Inquiry CRM with follow-up reminders",
  },
  {
    feature: "Multi-Branch & Staff Access Control",
    manual: "No audit trail or role permissions",
    certidesk: "Role-based staff permissions & full audit logs",
  },
];

export function ComparisonSection() {
  return (
    <Section spacing="md" background="default" className="border-border border-t">
      <Container size="lg">
        <SectionHeader
          eyebrow="Why Institutes Switch"
          title="Replace scattered registers with one unified operating system"
          description="See how CertiDesk Pro eliminates manual paperwork and gives your institute complete operational clarity."
        />

        <div className="border-border bg-background mt-10 overflow-hidden rounded-2xl border shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-border bg-surface border-b">
                  <th className="text-foreground px-6 py-4 font-semibold">
                    Capability
                  </th>
                  <th className="text-muted px-6 py-4 font-semibold">
                    Manual / Spreadsheets
                  </th>
                  <th className="text-primary px-6 py-4 font-bold">
                    CertiDesk Pro
                  </th>
                </tr>
              </thead>
              <tbody className="divide-border divide-y">
                {COMPARISON_ROWS.map((row) => (
                  <tr key={row.feature} className="hover:bg-surface/50 transition-colors">
                    <td className="text-foreground px-6 py-4 font-medium">
                      {row.feature}
                    </td>
                    <td className="text-muted px-6 py-4">
                      <span className="inline-flex items-center gap-2">
                        <XCircle className="h-4 w-4 shrink-0 text-rose-500" />
                        {row.manual}
                      </span>
                    </td>
                    <td className="text-foreground px-6 py-4 font-medium">
                      <span className="inline-flex items-center gap-2">
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                        {row.certidesk}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </Container>
    </Section>
  );
}
