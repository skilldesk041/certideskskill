import { getAdminFirestore } from "@/lib/firebase/admin";

export interface DefaultCourseTemplate {
  key: string;
  category: string;
  name: string;
  code: string;
  durationMonths: number;
  durationLabel: string;
  admissionFeePaise: number;
  marksheetEnabled: boolean;
  subjects: string[];
  updatedAt?: string;
}

export const INITIAL_DEFAULT_COURSES: DefaultCourseTemplate[] = [
  {
    key: "adca",
    category: "Computer Courses",
    name: "Advanced Diploma in Computer Application (ADCA)",
    code: "ADCA",
    durationMonths: 12,
    durationLabel: "12 MONTHS",
    admissionFeePaise: 20000, // ₹200
    marksheetEnabled: true,
    subjects: [
      "COMPUTER FUNDAMENTALS",
      "MS OFFICE (WORD, EXCEL, POWERPOINT)",
      "INTERNET",
      "DTP (PHOTOSHOP, COREL DRAW)",
      "TALLY PRIME WITH GST",
      "WEB DESIGN",
    ],
  },
  {
    key: "typing_en",
    category: "Computer Courses",
    name: "COMPUTER TYPING (ENGLISH)",
    code: "CT-EN",
    durationMonths: 3,
    durationLabel: "03 MONTHS",
    admissionFeePaise: 20000, // ₹200
    marksheetEnabled: false,
    subjects: ["ENGLISH (COMPUTER TYPING)"],
  },
  {
    key: "typing_hi",
    category: "Computer Courses",
    name: "COMPUTER TYPING (HINDI)",
    code: "CT-HI",
    durationMonths: 3,
    durationLabel: "03 MONTHS",
    admissionFeePaise: 20000, // ₹200
    marksheetEnabled: false,
    subjects: ["HINDI (COMPUTER TYPING)"],
  },
  {
    key: "typing_both",
    category: "Computer Courses",
    name: "COMPUTER TYPING (HINDI & ENGLISH)",
    code: "CT-HE",
    durationMonths: 6,
    durationLabel: "6 MONTHS",
    admissionFeePaise: 20000, // ₹200
    marksheetEnabled: false,
    subjects: ["HINDI (COMPUTER TYPING)", "ENGLISH (COMPUTER TYPING)"],
  },
  {
    key: "ccc",
    category: "Computer Courses",
    name: "CERTIFICATE IN COMPUTER COURSE (CCC)",
    code: "CCC",
    durationMonths: 3,
    durationLabel: "3 MONTHS",
    admissionFeePaise: 50000, // ₹500
    marksheetEnabled: true,
    subjects: [
      "FUNDAMENTALS OF COMPUTER, IT, WINDOWS, OPERATING",
      "MS OFFICE",
      "INSTALLATION & TROUBLESHOOTING",
      "INTERNET",
    ],
  },
];

function defaultCoursesCol() {
  return getAdminFirestore().collection("default_courses");
}

export async function listDefaultCourses(): Promise<DefaultCourseTemplate[]> {
  const snap = await defaultCoursesCol().get();
  if (snap.empty) {
    const now = new Date().toISOString();
    const batch = getAdminFirestore().batch();
    for (const item of INITIAL_DEFAULT_COURSES) {
      batch.set(defaultCoursesCol().doc(item.key), {
        ...item,
        updatedAt: now,
      });
    }
    await batch.commit();
    return INITIAL_DEFAULT_COURSES;
  }
  const byKey = new Map<string, DefaultCourseTemplate>();
  for (const doc of snap.docs) {
    byKey.set(doc.id, doc.data() as DefaultCourseTemplate);
  }
  return INITIAL_DEFAULT_COURSES.map((base) => byKey.get(base.key) ?? base);
}

export async function updateDefaultCourseAdmissionPrice(
  key: string,
  admissionFeeRupees: number
): Promise<DefaultCourseTemplate> {
  const base = INITIAL_DEFAULT_COURSES.find((c) => c.key === key);
  if (!base) {
    throw new Error("Default course not found.");
  }
  const admissionFeePaise = Math.max(0, Math.round(admissionFeeRupees * 100));
  const now = new Date().toISOString();
  const docRef = defaultCoursesCol().doc(key);
  const existing = await docRef.get();
  const current = existing.exists ? (existing.data() as DefaultCourseTemplate) : base;
  const updated: DefaultCourseTemplate = {
    ...current,
    admissionFeePaise,
    updatedAt: now,
  };
  await docRef.set(updated, { merge: true });

  // Sync updated admission price to existing institutes' matching default courses
  const instCoursesSnap = await getAdminFirestore()
    .collection("courses")
    .where("defaultCourseKey", "==", key)
    .get();
  if (!instCoursesSnap.empty) {
    const batch = getAdminFirestore().batch();
    for (const doc of instCoursesSnap.docs) {
      const c = doc.data();
      const monthly = typeof c.monthlyFeePaise === "number" ? c.monthlyFeePaise : 0;
      const months =
        typeof c.durationMonths === "number" ? c.durationMonths : current.durationMonths;
      batch.update(doc.ref, {
        admissionFeePaise,
        feePaise: monthly * months + admissionFeePaise,
        updatedAt: now,
      });
    }
    await batch.commit();
  }

  return updated;
}
