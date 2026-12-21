import { redirect } from "next/navigation";
import { getInstitutePortalSessionUser } from "@/lib/security/session";
import { hasStaffPermission } from "@/lib/security/permissions";
import { UdharClient } from "@/features/institutes/components/udhar-client";

export default async function UdharPage() {
  const user = await getInstitutePortalSessionUser();
  if (!user) redirect("/institute/login");
  if (!hasStaffPermission(user, "udhar:read")) redirect("/institute/dashboard");
  return (
    <UdharClient
      permissions={{
        manage: hasStaffPermission(user, "udhar:manage"),
        post: hasStaffPermission(user, "udhar:post"),
        reverse: hasStaffPermission(user, "udhar:reverse"),
        followup: hasStaffPermission(user, "udhar:followup"),
        export: hasStaffPermission(user, "udhar:export"),
      }}
    />
  );
}
