"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { signInWithEmailAndPassword } from "firebase/auth";
import { AlertCircle, CheckCircle2, KeyRound } from "lucide-react";
import { getClientAuth } from "@/lib/firebase/client";
import { PageContainer } from "@/components/layout";
import { Container } from "@/components/ui/container";
import { Section } from "@/components/ui/section";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button, buttonVariants } from "@/components/ui/button";

function ActivateStudentInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const token = searchParams.get("token") ?? "";

  const [checking, setChecking] = React.useState(Boolean(token));
  const [studentInfo, setStudentInfo] = React.useState<{
    studentCode: string;
    studentName: string;
    expiresAt: string;
  } | null>(null);
  const [error, setError] = React.useState<string | null>(
    token ? null : "Missing activation token."
  );
  const [newPassword, setNewPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);

  React.useEffect(() => {
    if (!token) return;
    let active = true;
    fetch(`/api/student/activate?token=${encodeURIComponent(token)}`)
      .then(async (res) => {
        const json = (await res.json()) as {
          ok: boolean;
          data?: {
            activation: {
              studentCode: string;
              studentName: string;
              expiresAt: string;
            };
          };
          error?: { message?: string };
        };
        if (!active) return;
        if (!res.ok || !json.ok || !json.data) {
          setError(json.error?.message ?? "Invalid or expired activation link.");
        } else {
          setStudentInfo(json.data.activation);
        }
      })
      .catch(() => {
        if (active) setError("Unable to verify activation link.");
      })
      .finally(() => {
        if (active) setChecking(false);
      });
    return () => {
      active = false;
    };
  }, [token]);

  const handleActivate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (newPassword.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/student/activate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, newPassword }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: { activated: { loginEmail: string; studentCode: string } };
        error?: { message?: string };
      };
      if (!res.ok || !json.ok || !json.data) {
        setError(json.error?.message ?? "Activation failed.");
        return;
      }

      const auth = getClientAuth();
      const cred = await signInWithEmailAndPassword(
        auth,
        json.data.activated.loginEmail,
        newPassword
      );
      const idToken = await cred.user.getIdToken();
      await fetch("/api/auth/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken, portal: "student" }),
      });

      router.push("/student/dashboard");
      router.refresh();
    } catch {
      setError("Network error while activating account.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <PageContainer>
      <Section spacing="lg" background="surface">
        <Container size="sm">
          <Card elevated>
            <CardHeader>
              <div className="flex items-center gap-2">
                <KeyRound className="text-primary h-5 w-5" aria-hidden="true" />
                <CardTitle>Student Account Activation</CardTitle>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              {checking ? (
                <p className="text-muted text-sm">Verifying activation link...</p>
              ) : error && !studentInfo ? (
                <div className="space-y-4">
                  <div
                    role="alert"
                    className="bg-danger-soft text-danger flex items-start gap-2 rounded-lg border border-red-200 p-3 text-sm"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{error}</span>
                  </div>
                  <Link
                    prefetch={false}
                    href="/login/student"
                    className={buttonVariants({ variant: "outline", size: "sm" })}
                  >
                    Go to Student Login
                  </Link>
                </div>
              ) : (
                <form onSubmit={handleActivate} className="space-y-4">
                  <div className="bg-surface border-border rounded-lg border p-3 text-xs">
                    <div className="flex items-center gap-1.5 font-semibold text-emerald-700">
                      <CheckCircle2 className="h-4 w-4" />
                      Verified Student: {studentInfo?.studentName} (
                      {studentInfo?.studentCode})
                    </div>
                    <p className="text-muted mt-1">
                      Set your password to activate your account and sign in directly.
                    </p>
                  </div>
                  {error && (
                    <div
                      role="alert"
                      className="bg-danger-soft text-danger flex items-start gap-2 rounded-lg border border-red-200 p-3 text-xs"
                    >
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>{error}</span>
                    </div>
                  )}
                  <Input
                    label="New Password"
                    type="password"
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    required
                  />
                  <Input
                    label="Confirm Password"
                    type="password"
                    minLength={8}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    required
                  />
                  <Button type="submit" fullWidth loading={submitting}>
                    Set Password &amp; Open Dashboard
                  </Button>
                </form>
              )}
            </CardContent>
          </Card>
        </Container>
      </Section>
    </PageContainer>
  );
}

export default function StudentActivatePage() {
  return (
    <React.Suspense
      fallback={<div className="p-8 text-center text-sm text-slate-500">Loading...</div>}
    >
      <ActivateStudentInner />
    </React.Suspense>
  );
}
