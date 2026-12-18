import type { MarksheetTemplateRecord } from "@/types/templates";
import type { StudentMarksheetRecord } from "@/types/academic";

export const MARKSHEET_DESIGNS = [
  ["standard", "Standard Academic Marksheet A4", "TPL_MKS_STANDARD_A4"],
  ["ledger", "University Formal Ledger", "TPL_MKS_UNIVERSITY_SEAL"],
  ["skill", "Technical & Skill Grade Card", "TPL_MKS_TECH_GRADE"],
  ["minimal", "Modern Minimalist Transcript", "TPL_MKS_MODERN_MINIMAL"],
  ["heritage", "Royal Heritage Marksheet", "TPL_MKS_ROYAL_BORDER"],
  ["royal", "Royal Navy & Gold", "TPL_MKS_ROYAL_NAVY"],
  ["classic", "Classic Academic", "TPL_MKS_CLASSIC"],
  ["corporate", "Modern Corporate", "TPL_MKS_CORPORATE"],
  ["transcript", "Premium Academic Transcript", "TPL_MKS_TRANSCRIPT"],
  ["professional", "Minimal Professional Marksheet", "TPL_MKS_PROFESSIONAL"],
] as const;

const escape = (value: unknown) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (char) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!
  );
const colour = (value: string | undefined, fallback: string) =>
  value && /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;
const asset = (value: string | undefined, alt: string) =>
  value && /^(https?:\/\/|data:image\/(?:png|jpeg|webp|svg\+xml)[;,])/i.test(value)
    ? `<img src="${escape(value)}" alt="${escape(alt)}">`
    : "";

export const DEMO_MARKSHEET: StudentMarksheetRecord = {
  id: "DEMO-0261",
  instituteId: "demo",
  examId: "demo",
  examTitle: "Final assessment",
  studentId: "demo",
  studentCode: "DCA-0261",
  studentName: "Anjali Verma",
  batchName: "2025–2026",
  marks: [
    "Computer Fundamentals",
    "Spreadsheet Applications",
    "Digital Communication",
    "Accounting Software",
    "Python Programming",
  ].map((subjectName, i) => ({
    subjectId: String(i),
    subjectName,
    maxMarks: 100,
    passingMarks: 40,
    theoryObtained: 34 + i,
    practicalObtained: 45 + i,
    obtainedMarks: 79 + i * 2,
  })),
  totalMax: 500,
  totalObtained: 415,
  percentage: 83,
  grade: "A",
  result: "PASS",
  published: true,
  updatedByUid: "demo",
  createdAt: "2026-06-30",
  updatedAt: "2026-06-30",
  printDetails: {
    institute_name: "Northfield Academy",
    institute_address: "18 Heritage Road, Lucknow",
    institute_contact: "academy.example · +91 00000 00000",
    student_code: "DCA-0261",
    father_name: "Raj Verma",
    enrollment_number: "NFA/DCA/0261",
    roll_number: "0261",
    course_name: "Diploma in Computer Applications",
    course_duration: "12 Months",
    exam_date: "24 June 2026",
    academic_session: "2025–2026",
    director_name: "Maya Sharma",
    signatory_name: "Rohan Sen",
    udyam_number: "DEMO REGISTRATION",
    student_photo:
      "data:image/svg+xml," +
      encodeURIComponent(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 75"><rect width="60" height="75" fill="#e4ebf4"/><circle cx="30" cy="26" r="13" fill="#a58060"/><path d="M5 72v-7a25 25 0 0 1 50 0v7" fill="#203c61"/></svg>'
      ),
  },
};

export function marksheetVariables(
  record: StudentMarksheetRecord,
  instituteName = "CertiDesk Institute"
) {
  return {
    institute_name: instituteName,
    ...record.printDetails,
    student_name: record.studentName,
    student_id: record.studentCode,
    marksheet_number: record.id,
    total_marks: String(record.totalMax),
    marks_obtained: String(record.totalObtained),
    percentage: record.percentage.toFixed(2) + "%",
    grade: record.grade,
    result: record.revoked ? "REVOKED" : record.result,
    issue_date: record.createdAt.slice(0, 10),
    exam_name: record.examTitle,
  } as Record<string, string>;
}

export function resolveMarksheetText(value: string, fields: Record<string, string>) {
  return value.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, key: string) =>
    Object.hasOwn(fields, key) ? fields[key]! : ""
  );
}

export function buildMarksheetDocument(
  template: MarksheetTemplateRecord,
  record: StudentMarksheetRecord,
  qr: string,
  instituteName?: string
) {
  const fields = marksheetVariables(record, instituteName);
  const design =
    MARKSHEET_DESIGNS.find(([key, , id]) =>
      template.design ? key === template.design : id === template.id
    )?.[0] ?? "standard";
  const landscape = template.orientation === "landscape";
  const split = record.marks.some((mark) => mark.practicalObtained !== undefined);
  const columns = template.columns.filter(
    ({ key }) => !["theoryObtained", "practicalObtained"].includes(key) || split
  );
  const defaultSplit = split && !columns.some(({ key }) => key === "practicalObtained");
  const finalColumns = defaultSplit
    ? [
        ...columns.slice(0, -1),
        { key: "theoryObtained", label: "Theory", widthPercent: 11, align: "center" },
        {
          key: "practicalObtained",
          label: "Practical",
          widthPercent: 11,
          align: "center",
        },
        ...columns.slice(-1),
      ]
    : columns;
  const cell = (
    key: string,
    mark: StudentMarksheetRecord["marks"][number],
    index: number
  ) => {
    if (key === "index") return index + 1;
    if (key === "status")
      return mark.passingMarks === undefined
        ? "—"
        : mark.obtainedMarks >= mark.passingMarks
          ? "Pass"
          : "Fail";
    return Object.hasOwn(mark, key) ? (mark[key as keyof typeof mark] ?? "—") : "—";
  };
  const detail = (label: string, key: string) =>
    fields[key] ? `<div><dt>${label}</dt><dd>${escape(fields[key])}</dd></div>` : "";
  const values = (entries: [string, string][]) =>
    entries.map(([label, key]) => detail(label, key)).join("");
  const overlays =
    template.elements
      ?.filter(
        (element) =>
          element.visible !== false &&
          !["marks_table", "qr_code", "student_photo", "signature", "seal"].includes(
            element.type
          )
      )
      .map((element) => {
        const text = resolveMarksheetText(element.content, fields);
        return `<div class="overlay" style="left:${element.xMm}mm;top:${element.yMm}mm;width:${element.widthMm}mm;min-height:${element.heightMm}mm;z-index:${element.zIndex ?? 1};border:${element.borderColorHex ? "1px solid " + colour(element.borderColorHex, "transparent") : "0"};font-family:${element.fontFamily === "TimesRoman" ? "Georgia,serif" : element.fontFamily === "Courier" ? "monospace" : "Arial,sans-serif"};font-size:${element.fontSizePt}pt;font-weight:${element.fontWeight === "bold" ? "bold" : "normal"};text-align:${["left", "center", "right"].includes(element.align) ? element.align : "left"};color:${colour(element.colorHex, "#15233b")};background:${colour(element.backgroundColorHex, "transparent")}">${element.type === "image" ? asset(text, element.label) : escape(text)}</div>`;
      })
      .join("") ?? "";
  return `<!doctype html><html lang="en"><meta charset="utf-8"><style>
@page{size:A4 ${landscape ? "landscape" : "portrait"};margin:9mm}
*{box-sizing:border-box}body{margin:0;background:${colour(template.paper, "#ffffff")};color:#15233b;font:10pt ${template.font === "serif" ? "Georgia,serif" : "Arial,sans-serif"};print-color-adjust:exact;-webkit-print-color-adjust:exact}
main{--ink:${colour(template.accent, "#12335a")};position:relative;padding:4mm;border:1px solid #b7c5d4;background:inherit}
header{display:flex;gap:4mm;align-items:center;border-bottom:2px solid var(--ink);padding-bottom:3mm}header img{width:17mm;height:17mm;object-fit:contain}h1,h2,p,dl{margin:0}h1{font-size:22pt;color:var(--ink)}header p{margin-top:1mm}
h2{font-size:14pt;text-align:center;padding:4mm 2mm;letter-spacing:.06em;color:var(--ink)}.registration{display:flex;gap:3mm;flex-wrap:wrap;margin-top:2mm;font-size:8pt}
.profile{display:flex;gap:4mm;align-items:start;padding:3mm 0;break-inside:avoid}.profile img{width:26mm;height:32mm;object-fit:cover;border:1px solid #b7c5d4}.profile dl{flex:1;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:2mm 4mm}dt{font-size:8pt;color:#455870}dd{margin:0;font-weight:bold;overflow-wrap:anywhere}
table{width:100%;table-layout:fixed;border-collapse:collapse;margin:3mm 0;font-size:9pt}thead{display:table-header-group}tr{break-inside:avoid}th,td{padding:${Math.min(5, Math.max(1, template.rowSpacing ?? 2))}mm 1.5mm;border:1px solid #c9d4e1;overflow-wrap:anywhere}th{background:var(--ink);color:white}tbody tr:nth-child(even){background:#edf2f8}.summary{display:flex;flex-wrap:wrap;justify-content:space-between;gap:3mm;background:#edf2f8;padding:3mm;border-left:3px solid var(--ink);break-inside:avoid}footer{margin-top:5mm;display:flex;justify-content:space-between;align-items:end;gap:3mm;break-inside:avoid}footer img{width:21mm;height:21mm;object-fit:contain}.sign{text-align:center;border-top:1px solid #71839a;min-width:30mm}.sign img{width:28mm;height:10mm}small{display:block;margin-top:3mm}.overlay{position:absolute;white-space:pre-wrap}.overlay img{max-width:100%;max-height:100%}
.royal,.heritage{border:4px double #b9903c;background-image:repeating-linear-gradient(45deg,#bc974809 0 1px,transparent 1px 6px)}.royal h2{background:var(--ink);color:#fff8dc;margin-top:3mm;border:2px solid #b9903c}.heritage header,.classic header{justify-content:center;text-align:center}.heritage h2,.ledger h2{font-family:Georgia,serif}.ledger table td{border-color:#56677a}.ledger .summary{border:1px solid #56677a;background:white}.skill .profile{background:#edf2f8;padding:3mm}.skill td:nth-child(n+3){font-family:monospace}.minimal,.professional{border:0}.minimal th,.professional th{background:#fff;color:var(--ink);border-width:0 0 2px}.minimal td,.professional td{border-width:0 0 1px}.minimal tbody tr:nth-child(even),.professional tbody tr:nth-child(even){background:transparent}.corporate header{background:var(--ink);color:white;padding:4mm}.corporate h1{color:white}.corporate h2{text-align:left}.classic{border:3px double var(--ink)}.transcript{border-left:4mm solid var(--ink)}.transcript h2{text-align:left}.professional .summary{background:transparent;border:1px solid #ccd5df}.professional .profile dl{grid-template-columns:repeat(3,minmax(0,1fr))}
.watermark{position:absolute;top:100mm;left:0;right:0;text-align:center;font:700 26pt Georgia,serif;color:#31496713;transform:rotate(-22deg);pointer-events:none;overflow:hidden}.heritage .profile{border-block:1px solid #b9903c}.heritage .profile img{order:2;border-radius:10mm}.classic .profile{padding-inline:4mm}.classic .profile dt{font-family:Georgia,serif}.skill h2{border-left:1mm solid var(--ink);text-align:left}.corporate .profile img{order:2}.corporate .summary dd{font-size:14pt}.transcript .registration{border-top:1px solid #aababd;padding-top:2mm}.transcript footer{border-top:2px solid var(--ink);padding-top:3mm}.ledger h2{text-transform:uppercase}.ledger header{border-bottom:4px double var(--ink)}
${landscape ? ".profile img{width:21mm;height:25mm}.profile dl{grid-template-columns:repeat(3,minmax(0,1fr));gap:1mm 3mm}header img{width:14mm;height:14mm}h1{font-size:19pt}h2{padding:2mm}footer{margin-top:3mm}footer img{width:17mm;height:17mm}.sign img{width:24mm;height:8mm}.summary{padding:2mm}small{margin-top:2mm}" : ""}
@media screen{body{width:${landscape ? 297 : 210}mm;padding:9mm}}
</style><main class="${design}">${template.watermarkText ? "<div class=watermark aria-hidden=true>" + escape(template.watermarkText) + "</div>" : ""}<header>${asset(fields.institute_logo, "Institute logo")}<div><h1>${escape(fields.institute_name)}</h1><p>${escape(fields.institute_address)}</p><p>${escape(fields.institute_contact)}</p><div class="registration">${values(
    [
      ["Udyam registration", "udyam_number"],
      ["Institute registration", "registration_number"],
      ["Certification", "iso_certification"],
    ]
  )}</div></div></header>
<h2>${escape(template.headerTitle)}</h2><div class="profile">${asset(fields.student_photo, "Student photograph")}<dl>${values(
    [
      ["Student", "student_name"],
      ["Father’s name", "father_name"],
      ["Enrollment", "enrollment_number"],
      ["Roll number", "roll_number"],
      ["Student ID", "student_id"],
      ["Course", "course_name"],
      ["Course duration", "course_duration"],
      ["Academic session", "academic_session"],
      ["Examination", "exam_name"],
      ["Examination date", "exam_date"],
    ]
  )}</dl></div>
<table><colgroup>${finalColumns.map((column) => `<col style="width:${Number(column.widthPercent) || 10}%">`).join("")}</colgroup><thead><tr>${finalColumns.map(({ label }) => `<th scope="col">${escape(label)}</th>`).join("")}</tr></thead><tbody>${record.marks.map((mark, index) => `<tr>${finalColumns.map(({ key, align }) => `<td style="text-align:${align === "left" ? "left" : align === "right" ? "right" : "center"}">${escape(cell(key, mark, index))}</td>`).join("")}</tr>`).join("")}</tbody></table>
<dl class="summary">${values([
    ["Maximum", "total_marks"],
    ["Obtained", "marks_obtained"],
    ["Percentage", "percentage"],
    ["Grade", "grade"],
    ["Result", "result"],
  ])}</dl><footer><div>${asset(qr, "Verification QR")}<small>Verify marksheet</small></div><div class="sign">${asset(fields.director_signature, "Director signature")}<p>${escape(fields.director_name || "Director")}</p></div><div class="sign">${asset(fields.authorized_signatory, "Authorized signature")}<p>${escape(fields.signatory_name || "Authorized Signatory")}</p></div></footer>
<small>${escape(record.id)} · ${escape(fields.issue_date)} · ${escape(template.footerNote)}</small>${overlays}</main></html>`;
}
