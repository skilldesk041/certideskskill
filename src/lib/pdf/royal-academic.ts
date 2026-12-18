import type {
  CertificateTemplateElement,
  CertificateTemplateRecord,
} from "@/types/templates";
import type { CertificateBranding } from "@/lib/validation/certificate-branding";
import type { CertificatePlaceholderValues } from "./certificate-placeholders";

export const ROYAL_ACADEMIC_ID = "TPL_CERT_ROYAL_ACADEMIC";
export const ROYAL_ACADEMIC_NAME = "Royal Academic – Navy & Gold";
export const ROYAL_ACADEMIC_KEY = "royal_academic";
const NAVY = "#0B2348";
const GOLD = "#C3942D";

export function buildRoyalAcademicTemplate(
  actorUid = "system"
): CertificateTemplateRecord {
  const layer = (
    key: string,
    label: string,
    content: string,
    [xMm, yMm, widthMm, heightMm]: [number, number, number, number],
    fontSizePt: number,
    options?: Partial<CertificateTemplateElement>
  ): CertificateTemplateElement => ({
    id: `royal-${key}`,
    type: "placeholder",
    label,
    content,
    xMm,
    yMm,
    widthMm,
    heightMm,
    fontSizePt,
    fontFamily: "Libre Baskerville",
    fontWeight: "normal",
    colorHex: NAVY,
    align: "center",
    zIndex: 5,
    ...options,
  });
  const strong = { fontWeight: "bold" } as const;
  const italic = { fontStyle: "italic" } as const;
  const image = { type: "image" } as const;
  const fine = { fontFamily: "Montserrat" } as const;
  const banner = {
    type: "banner",
    backgroundColorHex: NAVY,
    borderColorHex: GOLD,
    colorHex: "#FFFDF6",
    ...strong,
  } as const;
  const pill = { ...banner, type: "pill", ...fine } as const;
  const divider = { type: "divider", colorHex: GOLD } as const;
  const now = new Date().toISOString();
  return {
    id: ROYAL_ACADEMIC_ID,
    name: ROYAL_ACADEMIC_NAME,
    presetKey: ROYAL_ACADEMIC_KEY,
    orientation: "landscape",
    widthMm: 297,
    heightMm: 210,
    backgroundColorHex: "#FFFDF6",
    borderColorHex: GOLD,
    secondaryColorHex: NAVY,
    accentColorHex: GOLD,
    showPageBorder: true,
    showDoubleGoldBorder: true,
    showCornerDecorations: true,
    showGuillocheBg: true,
    showSealWatermark: false,
    watermarkText: "",
    status: "published",
    version: 1,
    updatedBy: actorUid,
    createdAt: now,
    updatedAt: now,
    elements: [
      layer("logo", "Institute logo", "{{institute_logo}}", [44, 6, 64, 24], 10, image),
      layer("institute", "Institute name", "{{institute_name}}", [114, 6, 143, 9], 26, {
        ...strong,
        align: "left",
      }),
      layer(
        "subtitle",
        "Institute subtitle",
        "{{institute_subtitle}}",
        [114, 15.2, 143, 5.5],
        12,
        { ...fine, align: "left" }
      ),
      layer(
        "contact",
        "Institute contact",
        "{{institute_contact}}",
        [114, 21.3, 143, 6.2],
        9.5,
        { ...fine, align: "left" }
      ),
      layer(
        "registration",
        "Registration and certification",
        "{{institute_registration_number}}",
        [37, 32, 223, 6.4],
        9,
        fine
      ),
      layer(
        "title",
        "Certificate title",
        "{{certificate_title}}",
        [66, 43, 165, 13],
        23,
        banner
      ),
      layer(
        "intro",
        "Opening line",
        "This is to certify that",
        [70, 58, 157, 6],
        13,
        italic
      ),
      layer("name", "Student name", "{{student_name}}", [54, 65, 189, 15], 34, {
        ...strong,
        ...italic,
        fontFamily: "Playfair Display",
      }),
      layer("name-divider", "Name divider", "", [79, 81, 139, 2], 8, divider),
      layer(
        "badge",
        "Academic achievement badge",
        "{{course_code}}",
        [15, 53, 38, 44],
        13,
        { type: "medal" }
      ),
      layer("photo", "Student photograph", "{{student_photo}}", [246, 54, 34, 42], 10, {
        ...image,
        showImageBorder: true,
        borderColorHex: GOLD,
        borderRadiusPx: 10,
      }),
      layer(
        "statement",
        "Certificate statement",
        "{{certificate_statement}}",
        [57, 84, 183, 13.5],
        12
      ),
      layer(
        "course",
        "Course title",
        "{{course_display_name}}",
        [46, 100, 205, 10],
        17,
        banner
      ),
      layer(
        "period",
        "Institute and course dates",
        "{{course_period_statement}}",
        [34, 112, 229, 6],
        11
      ),
      layer(
        "assessment",
        "Assessment statement",
        "{{assessment_statement}}",
        [33, 119, 231, 12],
        10.5
      ),
      layer(
        "metrics",
        "Academic information strip",
        "{{course_code}}",
        [14, 134, 269, 15.5],
        11,
        strong
      ),
      layer(
        "closing",
        "Closing statement",
        "We congratulate the candidate on this achievement and wish them continued success in their future academic and professional endeavours.",
        [52, 152, 193, 10.5],
        11.5,
        italic
      ),
      layer(
        "director-image",
        "Director signature",
        "{{director_signature}}",
        [46, 164, 37, 10],
        10,
        image
      ),
      layer("director-line", "Director divider", "", [43, 175, 43, 1.5], 8, divider),
      layer("director-name", "Director name", "{{director_name}}", [30, 177, 69, 5], 10, {
        ...fine,
        ...strong,
      }),
      layer(
        "director-title",
        "Director designation",
        "{{director_designation}}",
        [30, 182.5, 69, 5],
        9,
        fine
      ),
      layer("qr", "Verification QR", "QR", [122, 165, 24, 24], 9, { type: "qr_code" }),
      layer(
        "verify-heading",
        "Verify certificate",
        "Verify Certificate",
        [151, 170, 53, 5.5],
        11,
        { ...strong, ...fine, align: "left" }
      ),
      layer(
        "verify-url",
        "Verification URL",
        "{{verification_url}}",
        [151, 176, 48, 12],
        8,
        { ...fine, align: "left" }
      ),
      layer(
        "signatory-image",
        "Authorized signature",
        "{{authorized_signatory}}",
        [219, 164, 37, 10],
        10,
        image
      ),
      layer("signatory-line", "Signatory divider", "", [216, 175, 43, 1.5], 8, divider),
      layer(
        "signatory-name",
        "Signatory name",
        "{{signatory_name}}",
        [203, 177, 69, 5],
        10,
        { ...fine, ...strong }
      ),
      layer(
        "signatory-title",
        "Signatory designation",
        "{{signatory_designation}}",
        [203, 182.5, 69, 5],
        9,
        fine
      ),
      layer(
        "serial",
        "Certificate number",
        "Certificate No. {{certificate_number}}",
        [20, 194, 82, 7.5],
        9,
        pill
      ),
      layer("tagline", "Footer tagline", "{{footer_tagline}}", [103, 194, 91, 7.5], 11, {
        ...pill,
        ...italic,
        fontFamily: "Libre Baskerville",
        backgroundColorHex: GOLD,
        colorHex: NAVY,
      }),
      layer(
        "date",
        "Issue date",
        "Date of Issue · {{issue_date}}",
        [195, 194, 82, 7.5],
        9,
        pill
      ),
    ],
  };
}

export function applyRoyalBranding(
  template: CertificateTemplateRecord,
  branding: CertificateBranding
): CertificateTemplateRecord {
  const navy = template.secondaryColorHex ?? NAVY;
  const gold = template.accentColorHex ?? GOLD;
  const primary = branding.primaryColor ?? navy;
  const secondary = branding.secondaryColor ?? gold;
  const color = (value: string) =>
    value === navy ? primary : value === gold ? secondary : value;
  const hide = new Set<string>();
  if (branding.showPhoto === false) hide.add("royal-photo");
  if (branding.showBadge === false) hide.add("royal-badge");
  if (branding.showAcademic === false) {
    hide.add("royal-metrics");
    hide.add("royal-assessment");
  }
  if (branding.showRegistration === false) hide.add("royal-registration");
  if (branding.showQr === false) hide.add("royal-qr");
  return {
    ...template,
    secondaryColorHex: primary,
    accentColorHex: secondary,
    borderColorHex: color(template.borderColorHex),
    showGuillocheBg: branding.backgroundPattern ?? template.showGuillocheBg ?? true,
    showPageBorder: branding.border
      ? branding.border !== "none"
      : template.showPageBorder !== false,
    showCornerDecorations: branding.border
      ? branding.border === "ornate"
      : template.showCornerDecorations !== false,
    showDoubleGoldBorder: branding.border
      ? branding.border === "ornate"
      : template.showDoubleGoldBorder !== false,
    elements: template.elements.map((el) => ({
      ...el,
      colorHex: color(el.colorHex),
      ...(el.backgroundColorHex
        ? { backgroundColorHex: color(el.backgroundColorHex) }
        : {}),
      ...(el.borderColorHex ? { borderColorHex: color(el.borderColorHex) } : {}),
      ...(hide.has(el.id) ? { visible: false } : {}),
    })),
  };
}

export function layoutRoyalAcademic(
  template: CertificateTemplateRecord,
  values: CertificatePlaceholderValues
) {
  const shown = (id: string) =>
    template.elements.some((el) => el.id === id && el.visible !== false);
  const logo = Boolean(values.institute_logo) && shown("royal-logo");
  const photo = Boolean(values.student_photo) && shown("royal-photo");
  const badge = shown("royal-badge");
  const qr = shown("royal-qr");
  const metrics = shown("royal-metrics") && royalAcademicMetrics(values).length > 0;
  const assessment = shown("royal-assessment") && Boolean(values.assessment_statement);
  const registration =
    shown("royal-registration") && royalRegistrationFields(values).length > 0;
  return template.elements.flatMap((el) => {
    const id = el.id;
    if (el.visible === false) return [];
    if (
      (id === "royal-logo" && !logo) ||
      (id === "royal-photo" && !photo) ||
      (id === "royal-tagline" && !values.footer_tagline) ||
      (id === "royal-registration" && !registration) ||
      (id === "royal-assessment" && !assessment) ||
      (id === "royal-metrics" && !metrics)
    )
      return [];
    if (
      id.startsWith("royal-director-") &&
      !values.director_name &&
      !values.director_signature
    )
      return [];
    if (
      id.startsWith("royal-signatory-") &&
      !values.signatory_name &&
      !values.authorized_signatory
    )
      return [];
    if (
      (id === "royal-director-image" && !values.director_signature) ||
      (id === "royal-signatory-image" && !values.authorized_signatory)
    )
      return [];
    if (id === "royal-subtitle" && !values.institute_subtitle) return [];
    if (id === "royal-contact" && !values.institute_contact) return [];
    if (
      ["royal-institute", "royal-subtitle", "royal-contact", "royal-logo"].includes(id)
    ) {
      const headerShift = registration ? 0 : 2.5;
      const contactShift = id === "royal-contact" && !values.institute_subtitle ? -3 : 0;
      return [
        {
          ...el,
          yMm: el.yMm + headerShift + contactShift,
          ...(!logo ? { xMm: 26, widthMm: 245, align: "center" as const } : {}),
        },
      ];
    }
    if (["royal-intro", "royal-name", "royal-statement"].includes(id)) {
      const left = badge ? el.xMm : Math.max(23, el.xMm - 20);
      const right = el.xMm + el.widthMm + (photo ? 0 : 20);
      return [{ ...el, xMm: left, widthMm: right - left }];
    }
    if (id === "royal-metrics" && !assessment) return [{ ...el, yMm: el.yMm - 5 }];
    if (id === "royal-closing" && (!metrics || !assessment)) {
      return [{ ...el, yMm: el.yMm - (metrics ? 4 : assessment ? 9 : 14) }];
    }
    if (id === "royal-serial" && !values.footer_tagline) return [{ ...el, widthMm: 116 }];
    if (id === "royal-date" && !values.footer_tagline)
      return [{ ...el, xMm: 161, widthMm: 116 }];
    if (!qr && (id === "royal-verify-heading" || id === "royal-verify-url")) {
      return [{ ...el, xMm: 111, widthMm: 75, align: "center" as const }];
    }
    return [el];
  });
}

export function royalAcademicMetrics(values: CertificatePlaceholderValues) {
  return [
    { label: "Course Code", value: values.course_code, icon: "course" },
    { label: "Course Duration", value: values.course_duration, icon: "calendar" },
    { label: "Academic Session", value: values.academic_session, icon: "calendar" },
    { label: "Maximum Marks", value: values.maximum_marks, icon: "marks" },
    { label: "Marks Obtained", value: values.marks_obtained, icon: "trophy" },
    {
      label: "Percentage",
      value: values.percentage && `${values.percentage}%`,
      icon: "award",
    },
    { label: "Grade", value: values.grade, icon: "award" },
  ].filter(({ value }) => value?.trim());
}

export function royalRegistrationFields(values: CertificatePlaceholderValues) {
  return [
    { label: "Udyam Reg.", value: values.udyam_number },
    { label: "", value: values.iso_certification, accent: true },
    { label: "Institute Reg.", value: values.institute_registration_number },
  ].filter(({ value }) => value?.trim());
}

const demoPortrait = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 125"><rect width="100" height="125" fill="#eae1ce"/><circle cx="50" cy="43" r="21" fill="#a58661"/><path d="M12 106V95a38 38 0 0 1 76 0v11z" fill="#0b2348"/><text x="50" y="119" fill="#0b2348" font-family="sans-serif" font-size="9" text-anchor="middle">DEMO PHOTO</text></svg>')}`;
const demoLogo = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 76"><path d="M8 36 38 18 68 36 38 53Z" fill="#0b2348"/><path d="M22 44v12q16 12 32 0V44" fill="none" stroke="#c3942d" stroke-width="4"/><text x="77" y="51" fill="#0b2348" font-family="Georgia,serif" font-size="37" font-weight="bold">NFA</text></svg>')}`;
export const ROYAL_DEMO_VALUES: CertificatePlaceholderValues = {
  institute_name: "Northfield Academy",
  institute_subtitle: "Computer Education & Skills Development",
  institute_contact: "Sample Campus · academy.example · +00 000 0000",
  institute_logo: demoLogo,
  institute_registration_number: "DEMO REGISTRATION",
  student_name: "Anjali Verma",
  student_photo: demoPortrait,
  course_code: "DCA",
  course_duration: "12 months",
  course_full_name: "Diploma in Computer Applications",
  course_display_name: "Diploma in Computer Applications (DCA)",
  certificate_title: "Certificate of Completion",
  certificate_statement:
    "Daughter of Raj Verma, Enrollment No. DEMO-0147, has successfully completed the 12-month training programme in",
  course_period_statement:
    "Conducted by Northfield Academy from 01 Jan 2026 to 31 Dec 2026.",
  assessment_statement:
    "The candidate completed the course requirements, securing 84% with Grade A.",
  maximum_marks: "500",
  marks_obtained: "420",
  percentage: "84",
  grade: "A",
  academic_session: "2026",
  director_name: "Maya Sharma",
  director_designation: "Director",
  signatory_name: "Rohan Sen",
  signatory_designation: "Authorized Signatory",
  verification_url: "https://academy.example/verify/DEMO",
  footer_tagline: "Learn today. Lead tomorrow.",
  issue_date: "31 Dec 2026",
  certificate_number: "DEMO-0001",
};
