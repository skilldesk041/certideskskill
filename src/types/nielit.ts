export type NielitCourseType = "CCC" | "O Level";

export type NielitTab = "all" | "ccc" | "o_level";

export type NielitApplicationStatus =
  | "Not Filled"
  | "Documents Pending"
  | "Form Ready"
  | "Submitted"
  | "Accepted"
  | "Correction Required"
  | "Rejected";

export type NielitAdmitCardStatus = "Pending" | "Available" | "Delivered";

export type NielitResultStatus = "Pending" | "Passed" | "Failed" | "Absent" | "Reappear";

export type NielitCertificateStatus = "Pending" | "Received" | "Delivered";

export type NielitApplicationFeeStatus = "Pending" | "Paid" | "Exempt" | "Refunded";

export type NielitAttachmentKind = "formReceipt" | "admitCard";

export interface NielitAttachmentMeta {
  path: string;
  name: string;
  contentType: string;
  sizeBytes: number;
  uploadedAt: string;
}

export interface NielitProfileRecord {
  id: string;
  instituteId: string;
  studentId: string;
  candidateId?: string | null;
  registrationNumber?: string | null;
  registrationDate?: string | null;
  registrationValidity?: string | null;
  registeredEmail?: string | null;
  registeredMobile?: string | null;
  apaarId?: string | null;
  rollNumber?: string | null;
  aadhaarLinkedMobile?: string | null;
  category?: string | null;
  fatherName?: string | null;
  motherName?: string | null;
  qualification?: string | null;
  address?: string | null;
  notes?: string | null;
  createdAt: string;
  updatedAt: string;
  updatedByUid: string;
}

export interface NielitApplicationRecord {
  id: string;
  instituteId: string;
  studentId: string;
  courseType: NielitCourseType;
  applicationNumber?: string | null;
  formFillingDate?: string | null;
  submissionDate?: string | null;
  examMonth?: string | null;
  examYear?: number | null;
  transactionId?: string | null;
  applicationFeeStatus?: NielitApplicationFeeStatus | null;
  formReceiptAttachment?: NielitAttachmentMeta | null;
  remarks?: string | null;
  formStatus: NielitApplicationStatus;
  rollNumber?: string | null;
  examinationDate?: string | null;
  examCentre?: string | null;
  admitCardAttachment?: NielitAttachmentMeta | null;
  admitCardStatus: NielitAdmitCardStatus;
  resultDate?: string | null;
  resultStatus: NielitResultStatus;
  gradeOrMarks?: string | null;
  certificateStatus: NielitCertificateStatus;
  createdAt: string;
  updatedAt: string;
  createdByUid: string;
  updatedByUid: string;
}

export interface NielitSummaryKpis {
  totalStudents: number;
  formPending: number;
  formSubmitted: number;
  admitCardPending: number;
  resultAwaited: number;
  passed: number;
}

export interface NielitStudentListItem {
  studentId: string;
  studentCode: string;
  fullName: string;
  dob: string | null;
  phone: string;
  email: string;
  courseId: string | null;
  courseName: string;
  courseType: NielitCourseType;
  batchId: string | null;
  batchName: string;
  admissionDate: string | null;
  studentStatus: string;
  registrationNumber: string | null;
  candidateId: string | null;
  applicationId: string | null;
  applicationCount: number;
  applicationNumber: string | null;
  examMonth: string | null;
  examYear: number | null;
  submissionDate: string | null;
  rollNumber: string | null;
  formStatus: NielitApplicationStatus;
  admitCardStatus: NielitAdmitCardStatus;
  resultStatus: NielitResultStatus;
  certificateStatus: NielitCertificateStatus;
  gradeOrMarks: string | null;
}

export interface NielitFilterOptions {
  batches: Array<{ id: string; name: string; courseId: string }>;
  examYears: number[];
}

export interface NielitListResponse {
  items: NielitStudentListItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  kpis: NielitSummaryKpis;
  filterOptions: NielitFilterOptions;
}

export interface NielitStudentDetailResponse {
  student: {
    id: string;
    studentCode: string;
    fullName: string;
    email: string;
    phone: string;
    dob: string | null;
    gender: string | null;
    guardianName: string | null;
    motherName: string | null;
    guardianPhone: string | null;
    address: string | null;
    admissionDate: string | null;
    courseId: string | null;
    courseName: string;
    courseType: NielitCourseType;
    batchId: string | null;
    batchName: string;
    status: string;
    photoDataUrl: string | null;
    photoUrl: string | null;
  };
  profile: NielitProfileRecord | null;
  applications: NielitApplicationRecord[];
}
