"use client";

import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";

export function PrintStudentProfile() {
  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      className="print:hidden"
      onClick={() => window.print()}
    >
      <Printer className="size-4" aria-hidden /> Print profile
    </Button>
  );
}
