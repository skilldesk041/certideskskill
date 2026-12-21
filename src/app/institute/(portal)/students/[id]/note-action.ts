"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getInstitutePortalSessionUser } from "@/lib/security/session";
import { addStudentProfileNote } from "@/services/student.service";

export async function saveProfileNote(
  id: string,
  _previous: { error: string; success: boolean },
  form: FormData
) {
  const user = await getInstitutePortalSessionUser();
  if (!user) return { error: "Sign in again to save a note.", success: false };
  const input = z
    .object({
      text: z.string().trim().min(1, "Enter a note.").max(1000),
      followUpDate: z.union([z.string().date(), z.literal("")]),
      priority: z.enum(["low", "normal", "high", "urgent"]).optional(),
      assignedStaffName: z.string().trim().max(80).optional(),
    })
    .safeParse({
      text: form.get("text"),
      followUpDate: form.get("followUpDate"),
      priority: form.get("priority") || "normal",
      assignedStaffName: form.get("assignedStaffName") || undefined,
    });
  if (!input.success)
    return { error: input.error.issues[0]?.message ?? "Invalid note.", success: false };
  try {
    await addStudentProfileNote(
      user,
      id,
      input.data.text,
      input.data.followUpDate || null,
      {
        priority: input.data.priority ?? "normal",
        assignedStaffName: input.data.assignedStaffName || null,
      }
    );
  } catch {
    return {
      error: "Could not save this note. Check your access and try again.",
      success: false,
    };
  }
  revalidatePath("/institute/students/" + encodeURIComponent(id));
  return { error: "", success: true };
}
