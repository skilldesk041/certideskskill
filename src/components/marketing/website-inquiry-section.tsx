"use client";

import { Container } from "@/components/ui/container";
import { Section } from "@/components/ui/section";
import { SectionHeader } from "@/components/layout";
import { PaperPlane, type PaperPlaneData } from "./paper-plane-contact";

export function WebsiteInquirySection() {
  const handleSubmit = async (data: PaperPlaneData) => {
    const res = await fetch("/api/public/website-inquiries", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    if (!res.ok) {
      throw new Error("Failed to submit inquiry");
    }
  };

  return (
    <Section spacing="md" background="surface" className="border-border border-t">
      <Container>
        <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-5">
            <SectionHeader
              eyebrow="Send Us a Note"
              title="Have a question about CertiDesk?"
              description="Write a quick message and send it straight to our team. We respond to every institute inquiry promptly."
            />
            <ul className="text-muted space-y-2 text-sm">
              <li>• Instant delivery to the Website Inquiries inbox</li>
              <li>• Demo scheduling, onboarding help, and custom pricing</li>
              <li>• Direct reply to your email address</li>
            </ul>
          </div>
          <div className="lg:col-span-7">
            <PaperPlane
              to="CertiDesk Team"
              sentTitle="Your inquiry is on its way!"
              placeholder="Tell us about your institute, student strength, or question…"
              accent="#2563eb"
              watermark={false}
              onSubmit={handleSubmit}
            />
          </div>
        </div>
      </Container>
    </Section>
  );
}
