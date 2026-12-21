"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { signInWithCustomToken } from "firebase/auth";
import { AlertCircle, CheckCircle2, Loader2 } from "lucide-react";
import { getClientAuth, isFirebaseClientConfigured } from "@/lib/firebase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { buttonVariants } from "@/components/ui/button";

function DirectLoginInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const token = searchParams?.get("token") ?? "";
  const [status, setStatus] = React.useState<"loading" | "success" | "error">(() =>
    token ? "loading" : "error"
  );
  const [error, setError] = React.useState<string | null>(() =>
    token ? null : "Missing login token. Please request a new login link or QR code."
  );

  React.useEffect(() => {
    if (!token) return;
    let active = true;

    async function authenticate() {
      try {
        const res = await fetch("/api/student/direct-login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token }),
        });
        const json = (await res.json()) as {
          ok: boolean;
          data?: { customToken: string; studentName: string };
          error?: { message?: string };
        };
        if (!res.ok || !json.ok || !json.data) {
          if (active) {
            setStatus("error");
            setError(json.error?.message ?? "This login link is invalid or expired.");
          }
          return;
        }

        if (!isFirebaseClientConfigured()) {
          if (active) {
            setStatus("error");
            setError("Firebase authentication is not configured.");
          }
          return;
        }

        const cred = await signInWithCustomToken(getClientAuth(), json.data.customToken);
        const idToken = await cred.user.getIdToken(true);
        const sessionRes = await fetch("/api/auth/session", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ idToken, portal: "student" }),
        });

        if (!sessionRes.ok) {
          if (active) {
            setStatus("error");
            setError("Could not establish student session. Please sign in manually.");
          }
          return;
        }

        if (active) {
          setStatus("success");
          router.replace("/student/dashboard");
        }
      } catch {
        if (active) {
          setStatus("error");
          setError("Network error while verifying your login link.");
        }
      }
    }

    void authenticate();
    return () => {
      active = false;
    };
  }, [token, router]);

  return (
    <div className="bg-surface flex min-h-screen items-center justify-center p-4">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle>Student Quick Login</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {status === "loading" && (
            <div className="text-muted flex items-center gap-3 text-sm">
              <Loader2 className="text-primary h-5 w-5 animate-spin" />
              <span>Verifying your secure login token...</span>
            </div>
          )}
          {status === "success" && (
            <div className="bg-success-soft text-success flex items-center gap-2 rounded-xl p-3 text-sm">
              <CheckCircle2 className="h-5 w-5 shrink-0" />
              <span>Authenticated! Redirecting to your Student Dashboard...</span>
            </div>
          )}
          {status === "error" && (
            <div className="space-y-4">
              <div className="bg-danger-soft text-danger flex items-start gap-2 rounded-xl p-3 text-sm">
                <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
                <span>{error}</span>
              </div>
              <Link
                prefetch={false}
                href="/student/login"
                className={buttonVariants({ variant: "primary", size: "sm" })}
              >
                Go to Student Login
              </Link>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export default function StudentDirectLoginPage() {
  return (
    <React.Suspense
      fallback={
        <div className="bg-surface flex min-h-screen items-center justify-center p-4 text-sm">
          Loading...
        </div>
      }
    >
      <DirectLoginInner />
    </React.Suspense>
  );
}
