import "server-only";
import { getAdminAuth, getAdminFirestore } from "@/lib/firebase/admin";
import type {
  AuthReconciliationItem,
  AuthReconciliationSummary,
} from "@/types/ghost-data";

/**
 * Reconciles Firebase Authentication accounts against Firestore `users` profiles
 * and `institutes` existence. Never fabricates login history.
 */
export async function getAuthReconciliationSummary(): Promise<AuthReconciliationSummary> {
  const auth = getAdminAuth();
  const db = getAdminFirestore();

  const [instSnap, usersSnap] = await Promise.all([
    db.collection("institutes").select().get(),
    db.collection("users").get(),
  ]);

  const existingInstituteIds = new Set(instSnap.docs.map((d) => d.id));
  const firestoreUsersMap = new Map<string, Record<string, unknown>>();
  usersSnap.docs.forEach((d) => {
    firestoreUsersMap.set(d.id, d.data() as Record<string, unknown>);
  });

  const authUsersMap = new Map<
    string,
    {
      uid: string;
      email: string | null;
      disabled: boolean;
      emailVerified: boolean;
      lastSignInTime: string | null;
      creationTime: string | null;
    }
  >();

  let pageToken: string | undefined = undefined;
  do {
    const res = await auth.listUsers(1000, pageToken);
    for (const u of res.users) {
      authUsersMap.set(u.uid, {
        uid: u.uid,
        email: u.email ?? null,
        disabled: u.disabled,
        emailVerified: u.emailVerified,
        lastSignInTime: u.metadata.lastSignInTime ?? null,
        creationTime: u.metadata.creationTime ?? null,
      });
    }
    pageToken = res.pageToken;
  } while (pageToken);

  const allUids = new Set<string>([...authUsersMap.keys(), ...firestoreUsersMap.keys()]);
  const items: AuthReconciliationItem[] = [];

  let instituteAdmins = 0;
  let staff = 0;
  let students = 0;
  let superAdmins = 0;
  let missingAuthProfiles = 0;
  let missingFirestoreProfiles = 0;
  let invalidInstituteMappings = 0;
  let unverifiedAccounts = 0;
  let disabledAccounts = 0;
  let potentialOrphanAccounts = 0;

  for (const uid of allUids) {
    const authUser = authUsersMap.get(uid);
    const fsUser = firestoreUsersMap.get(uid);

    const authExists = Boolean(authUser);
    const profileExists = Boolean(fsUser);
    const role = (fsUser?.role as string | undefined) ?? null;
    const instituteId = (fsUser?.instituteId as string | undefined) ?? null;
    const instituteExists = instituteId ? existingInstituteIds.has(instituteId) : null;
    const disabled = authUser?.disabled ?? false;
    const emailVerified = authUser?.emailVerified ?? false;
    const isProtectedSuperAdmin = role === "super_admin";

    if (role === "institute_admin") instituteAdmins += 1;
    else if (role === "staff") staff += 1;
    else if (role === "student") students += 1;
    else if (role === "super_admin") superAdmins += 1;

    if (!authExists) missingAuthProfiles += 1;
    if (!profileExists) missingFirestoreProfiles += 1;
    if (instituteId && instituteExists === false) invalidInstituteMappings += 1;
    if (authExists && !emailVerified) unverifiedAccounts += 1;
    if (disabled) disabledAccounts += 1;

    let accountStatus: AuthReconciliationItem["accountStatus"] = "valid";
    let recommendedAction = "No action required.";

    if (!profileExists && authExists) {
      accountStatus = "missing_profile";
      recommendedAction =
        "Inspect Auth account; do not auto-delete without verification.";
      potentialOrphanAccounts += 1;
    } else if (!authExists && profileExists) {
      accountStatus = "missing_auth";
      recommendedAction =
        "Firestore profile has no Firebase Auth account; review or quarantine.";
      potentialOrphanAccounts += 1;
    } else if (instituteId && instituteExists === false) {
      accountStatus = "invalid_institute";
      recommendedAction =
        "Institute no longer exists; verify shared ownership before cleanup.";
      potentialOrphanAccounts += 1;
    } else if (disabled && fsUser?.status === "active") {
      accountStatus = "disabled_with_access";
      recommendedAction = "Sync Firestore status to disabled and revoke active sessions.";
    }

    items.push({
      uid,
      email: authUser?.email ?? (fsUser?.email as string | undefined) ?? null,
      role,
      instituteId,
      instituteExists,
      authExists,
      profileExists,
      disabled,
      emailVerified,
      lastSignInTime: authUser?.lastSignInTime ?? null,
      creationTime:
        authUser?.creationTime ?? (fsUser?.createdAt as string | undefined) ?? null,
      accountStatus,
      recommendedAction,
      isProtectedSuperAdmin,
    });
  }

  return {
    totalAuthAccounts: authUsersMap.size,
    totalFirestoreProfiles: firestoreUsersMap.size,
    instituteAdmins,
    staff,
    students,
    superAdmins,
    missingAuthProfiles,
    missingFirestoreProfiles,
    invalidInstituteMappings,
    unverifiedAccounts,
    disabledAccounts,
    potentialOrphanAccounts,
    items,
    generatedAt: new Date().toISOString(),
  };
}
