export interface CourseSubject {
  id: string;
  name: string;
  code: string;
  order: number;
  maxMarks: number;
  passingMarks?: number | undefined;
  theoryMaxMarks?: number | undefined;
  practicalMaxMarks?: number | undefined;
  type?: "theory" | "practical" | "both" | undefined;
  active?: boolean | undefined;
}

export interface CourseRecord {
  id: string;
  instituteId: string;
  name: string;
  code: string;
  category?: string;
  duration: string;
  durationMonths?: number;
  monthlyFeePaise?: number;
  feePaise: number;
  admissionFeePaise?: number;
  certificateEligible?: boolean;
  marksheetEnabled?: boolean;
  description: string;
  subjects: CourseSubject[];
  status: "active" | "inactive" | "archived" | "deleted";
  enrolledCount?: number;
  deletedAt?: string | null;
  deletedBy?: string | null;
  deletionReason?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BatchRecord {
  id: string;
  instituteId: string;
  name: string;
  code?: string;
  courseId: string;
  courseName: string;
  timing: string;
  startDate?: string;
  expectedEndDate?: string;
  workingDays?: string[];
  room?: string | null;
  description?: string;
  teacherUid: string | null;
  teacherName: string | null;
  capacity: number;
  enrolledCount: number;
  status: "active" | "completed" | "inactive" | "archived";
  createdAt: string;
  updatedAt: string;
}

export interface StudentBatchTransferRecord {
  id: string;
  instituteId: string;
  studentId: string;
  studentCode: string;
  studentName: string;
  oldCourseId: string | null;
  oldCourseName: string;
  oldBatchId: string | null;
  oldBatchName: string;
  newCourseId: string;
  newCourseName: string;
  newBatchId: string;
  newBatchName: string;
  effectiveDate: string;
  reason: string;
  actorUid: string;
  createdAt: string;
}

export type AttendanceStatus = "present" | "absent" | "leave" | "late";

export type AttendanceSessionStatus =
  | "not_started"
  | "partially_marked"
  | "completed"
  | "holiday"
  | "cancelled";

export interface AttendanceHoliday {
  date: string; // YYYY-MM-DD
  name: string;
}

export interface AttendanceSettingsRecord {
  instituteId: string;
  minRequiredPercentage: number;
  workingDays: number[]; // 0 = Sun ... 6 = Sat
  weeklyHolidays: number[]; // 0 = Sun ... 6 = Sat
  customHolidays: AttendanceHoliday[];
  enableLateStatus: boolean;
  lateCountsAsPresent: boolean;
  leaveCountsInDenominator: boolean;
  allowPastDateEditing: boolean;
  pastDateEditWindowDays: number;
  requireCorrectionReason: boolean;
  consecutiveAbsenceThreshold: number;
  lowAttendanceThreshold: number;
  updatedAt: string;
  updatedByUid: string | null;
}

export interface AttendanceRecord {
  id: string;
  instituteId: string;
  batchId: string;
  batchName: string;
  courseId?: string | null;
  courseName?: string | null;
  classSessionId?: string | null;
  studentId: string;
  studentCode: string;
  studentName: string;
  date: string;
  status: AttendanceStatus;
  remarks?: string | null;
  previousStatus?: AttendanceStatus | null;
  correctionReason?: string | null;
  markedByUid: string;
  markedByName?: string | null;
  editedByUid: string | null;
  editedByName?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AttendanceAuditRecord {
  id: string;
  instituteId: string;
  recordId: string;
  studentId: string;
  studentCode: string;
  studentName: string;
  batchId: string;
  batchName: string;
  date: string;
  previousStatus: AttendanceStatus | null;
  newStatus: AttendanceStatus;
  correctionReason: string | null;
  changedByUid: string;
  changedByName: string;
  changedAt: string;
}

export type AttendanceFollowUpContactStatus =
  | "not_contacted"
  | "called"
  | "messaged"
  | "parent_notified"
  | "no_response";

export interface AttendanceFollowUpRecord {
  id: string;
  instituteId: string;
  studentId: string;
  studentCode: string;
  studentName: string;
  batchId: string | null;
  batchName: string;
  courseName: string;
  note: string;
  followUpDate: string; // YYYY-MM-DD
  contactStatus: AttendanceFollowUpContactStatus;
  status: "pending" | "resolved";
  createdByUid: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
}

export interface StudentFeePlanRecord {
  id: string;
  instituteId: string;
  studentId: string;
  studentCode: string;
  studentName: string;
  courseName: string;
  totalFeePaise: number;
  monthlyFeePaise?: number;
  durationMonths?: number;
  admissionFeePaise?: number;
  startDate?: string;
  feeStartMonth?: string;
  paidByLabel?: Record<string, number>;
  certificateFeePaise?: number;
  retainedInstallments?: Array<{ label: string; monthKey: string; amountPaise: number }>;
  protectedInstallments?: Array<{ label: string; monthKey: string }>;
  discountPaise: number;
  paidPaise: number;
  pendingPaise: number;
  createdAt: string;
  updatedAt: string;
}

export interface FeePaymentRecord {
  id: string;
  receiptNo: string;
  instituteId: string;
  feePlanId: string;
  studentId: string;
  studentName: string;
  amountPaise: number;
  paymentMode: "cash" | "upi" | "bank_transfer" | "card";
  note: string;
  collectedByUid: string;
  paidAt: string;
  status?: "posted" | "reversed";
  reversalRef?: string | null;
  createdAt: string;
}

export type UpiClaimStatus = "pending_verification" | "approved" | "rejected";

export interface StudentUpiPaymentClaimRecord {
  id: string;
  instituteId: string;
  studentId: string;
  studentCode: string;
  studentName: string;
  feePlanId: string;
  courseName: string;
  amountPaise: number;
  paymentScope: "full" | "partial";
  upiId: string;
  upiDisplayName: string;
  utrNumber: string;
  paymentDate: string;
  note?: string | undefined;
  status: UpiClaimStatus;
  reviewedByUid?: string | undefined;
  reviewedAt?: string | undefined;
  rejectionReason?: string | undefined;
  feePaymentId?: string | undefined;
  receiptNo?: string | undefined;
  createdAt: string;
  updatedAt: string;
}

export interface ExamSubject {
  id: string;
  name: string;
  maxMarks: number;
  passingMarks: number;
}

export interface ExaminationRecord {
  id: string;
  instituteId: string;
  title: string;
  batchId: string;
  batchName: string;
  examDate: string;
  subjects: ExamSubject[];
  status: "scheduled" | "published" | "completed";
  createdAt: string;
  updatedAt: string;
}

export interface ExamMarkEntry {
  subjectId: string;
  subjectName: string;
  maxMarks: number;
  obtainedMarks: number;
  passingMarks?: number | undefined;
  theoryObtained?: number | undefined;
  practicalObtained?: number | undefined;
}

export interface StudentMarksheetRecord {
  templateVersion?: { templateId: string; version: number } | undefined;
  printDetails?: Record<string, string> | undefined;
  id: string;
  verificationId?: string | undefined;
  instituteId: string;
  examId: string;
  examTitle: string;
  studentId: string;
  studentCode: string;
  studentName: string;
  batchName: string;
  marks: ExamMarkEntry[];
  totalObtained: number;
  totalMax: number;
  percentage: number;
  grade: string;
  result: "PASS" | "FAIL";
  published: boolean;
  revoked?: boolean | undefined;
  revokeReason?: string | undefined;
  updatedByUid: string;
  createdAt: string;
  updatedAt: string;
}

export type CertificateTemplateId = "classic" | "modern" | "merit" | "royal_academic";

export interface CertificateRecord {
  id: string;
  certificateNumber: string;
  verificationId: string;
  instituteId: string;
  instituteName: string;
  studentId: string;
  studentCode: string;
  studentName: string;
  courseName: string;
  templateId: CertificateTemplateId;
  templateVersion?: { templateId: string; version: number; name?: string } | undefined;
  grade: string;
  status: "issued" | "revoked";
  revokeReason: string | null;
  issuedByUid: string;
  issuedAt: string;
  updatedAt: string;
}
