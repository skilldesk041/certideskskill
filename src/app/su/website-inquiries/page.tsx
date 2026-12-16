import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/security/session";
import { listWebsiteInquiries } from "@/services/website-inquiry.service";
import { WebsiteInquiriesClient } from "@/features/super-admin/components/website-inquiries-client";

export const metadata: Metadata = {
  title: "Website Inquiries",
  robots: { index: false, follow: false },
};

export default async function SuWebsiteInquiriesPage() {
  const user = await getSessionUser();
  if (!user || user.role !== "super_admin") {
    redirect("/su/login");
  }

  const inquiries = await listWebsiteInquiries(user);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-foreground text-xl font-bold tracking-tight">
          Website Inquiries
        </h2>
        <p className="text-muted text-sm">
          Messages submitted from the homepage Paper Plane contact form.
        </p>
      </div>
      <WebsiteInquiriesClient initialInquiries={inquiries} />
    </div>
  );
}
