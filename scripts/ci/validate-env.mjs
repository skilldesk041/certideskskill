#!/usr/bin/env node
/**
 * Validates environment safety before preview/CI builds (never prints secret values).
 */
const envName = process.env.VERCEL_ENV || process.env.NODE_ENV || "development";
const isPreview = envName === "preview";

const issues = [];

if (isPreview) {
  if (process.env.VOICE_AI_OUTBOUND_CALLING_ENABLED === "true") {
    issues.push(
      "VOICE_AI_OUTBOUND_CALLING_ENABLED must be false in preview environments."
    );
  }
  const razorpayKey = process.env.RAZORPAY_KEY_ID || "";
  if (razorpayKey.startsWith("rzp_live_")) {
    issues.push(
      "Live Razorpay key (rzp_live_*) must NOT be configured in preview environments."
    );
  }
  if (
    process.env.SUPER_ADMIN_SECRET_CODE &&
    process.env.SUPER_ADMIN_SECRET_CODE.length < 8
  ) {
    issues.push("SUPER_ADMIN_SECRET_CODE is too short.");
  }
}

if (issues.length > 0) {
  console.error("Environment safety validation FAILED:");
  for (const issue of issues) {
    console.error(`  - ${issue}`);
  }
  process.exit(1);
}

console.log(
  `Environment validation passed (mode=${envName}, checks=${isPreview ? "strict_preview" : "standard"}).`
);
