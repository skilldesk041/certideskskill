import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/security/session";
import {
  listWebsiteInquiries,
  type WebsiteInquiryRecord,
} from "@/services/website-inquiry.service";
import { WebsiteInquiriesClient } from "@/features/super-admin/components/website-inquiries-client";

export const metadata: Metadata = {
  title: "Website Inquiries",
  robots: { index: false, follow: false },
};

export default async function SuWebsiteInquiriesPage() {
  const user = await getSessionUser();
  if (!user || user.role !== "super_admin") {
    redirect("/su");
  }

  let inquiries: WebsiteInquiryRecord[] = [];
  let initialError: string | null = null;

  try {
    inquiries = await listWebsiteInquiries(user);
  } catch (error) {
    console.error("Failed to load website inquiries:", error);
    initialError = "Unable to load website inquiries right now. Please try again.";
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-foreground text-xl font-bold tracking-tight">
          Website Inquiries
        </h2>
        <p className="text-muted text-sm">
          Review and respond to messages submitted through the homepage contact form.
        </p>
      </div>
      <WebsiteInquiriesClient initialInquiries={inquiries} initialError={initialError} />
    </div>
  );
}
