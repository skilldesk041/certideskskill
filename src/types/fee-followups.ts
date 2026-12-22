export type FollowUpContactMethod =
  | "phone_call"
  | "whatsapp"
  | "sms"
  | "in_person"
  | "other";

export type FollowUpContactedPerson =
  | "student"
  | "father"
  | "mother"
  | "guardian"
  | "other";

export type FollowUpCallOutcome =
  | "promised_to_pay"
  | "partial_payment_promised"
  | "requested_more_time"
  | "call_not_answered"
  | "phone_switched_off"
  | "unable_to_reach"
  | "payment_disputed"
  | "already_paid_verification"
  | "no_commitment_given"
  | "other";

export type FollowUpDelayReason =
  | "financial_difficulty"
  | "salary_pending"
  | "family_circumstances"
  | "medical_circumstances"
  | "forgot_payment"
  | "requested_extension"
  | "course_discontinued"
  | "fee_dispute"
  | "other";

export type FollowUpTaskStatus =
  | "pending"
  | "due_today"
  | "overdue"
  | "completed"
  | "cancelled";

export type PaymentPromiseStatus =
  | "active"
  | "due_today"
  | "missed"
  | "partially_fulfilled"
  | "fulfilled"
  | "rescheduled"
  | "cancelled";

export type FollowUpPriority = "low" | "normal" | "high" | "urgent";

export type FollowUpActivityType =
  | "call_recorded"
  | "whatsapp_recorded"
  | "note_added"
  | "promise_created"
  | "promise_rescheduled"
  | "followup_completed"
  | "reminder_triggered"
  | "partial_payment_received"
  | "promise_fulfilled"
  | "promise_missed"
  | "fee_refund_processed"
  | "promise_cancelled"
  | "followup_resolved"
  | "revision_created";

export interface FeeFollowUpRecord {
  id: string;
  instituteId: string;
  studentId: string;
  studentCode: string;
  studentName: string;
  courseId?: string | null;
  courseName: string;
  batchId?: string | null;
  batchName: string;
  contactAt: string; // ISO timestamp
  contactMethod: FollowUpContactMethod;
  contactedPerson: FollowUpContactedPerson;
  callOutcome: FollowUpCallOutcome;
  delayReason: FollowUpDelayReason;
  customDelayReason?: string | null;
  notes: string;
  nextAction?: string | null;
  nextFollowUpDate?: string | null; // YYYY-MM-DD
  reminderTime?: string | null; // HH:mm
  reminderEnabled: boolean;
  reminderPriority: FollowUpPriority;
  status: FollowUpTaskStatus;
  resolvedAt?: string | null;
  resolvedBy?: string | null;
  resolutionNote?: string | null;
  linkedPromiseId?: string | null;
  revisionOfId?: string | null;
  createdBy: string;
  createdByName: string;
  assignedTo: string;
  assignedToName: string;
  createdAt: string;
  updatedAt: string;
}

export interface FeePaymentPromiseRecord {
  id: string;
  instituteId: string;
  studentId: string;
  studentCode: string;
  studentName: string;
  courseId?: string | null;
  courseName: string;
  batchId?: string | null;
  batchName: string;
  followUpId?: string | null;
  promisedAmountPaise: number;
  fulfilledAmountPaise: number;
  outstandingAmountPaise: number;
  promiseDate: string; // YYYY-MM-DD
  preferredMethod?: string | null;
  installmentLabels: string[];
  notes?: string | null;
  status: PaymentPromiseStatus;
  rescheduledFromId?: string | null;
  rescheduledToId?: string | null;
  rescheduleReason?: string | null;
  cancellationReason?: string | null;
  cancelledAt?: string | null;
  fulfilledAt?: string | null;
  missedAt?: string | null;
  idempotencyKey?: string | null;
  createdBy: string;
  createdByName: string;
  assignedTo: string;
  assignedToName: string;
  createdAt: string;
  updatedAt: string;
}

export interface FeePromiseAllocationRecord {
  id: string;
  instituteId: string;
  studentId: string;
  promiseId: string;
  paymentId: string;
  receiptNo?: string | null;
  refundId?: string | null;
  amountPaise: number;
  status: "allocated" | "reversed";
  reversedAt?: string | null;
  reversalReason?: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface FeeFollowUpReminderRecord {
  id: string;
  instituteId: string;
  studentId: string;
  studentName: string;
  studentCode: string;
  followUpId?: string | null;
  promiseId?: string | null;
  reminderType:
    | "promise_due_today"
    | "followup_due_today"
    | "upcoming_promise"
    | "missed_promise"
    | "overdue_followup";
  scheduledDate: string; // YYYY-MM-DD
  scheduledTime: string; // HH:mm
  priority: FollowUpPriority;
  assignedTo: string;
  status: "pending" | "triggered" | "cancelled" | "failed";
  retryCount: number;
  lastError?: string | null;
  triggeredAt?: string | null;
  cancelledAt?: string | null;
  idempotencyKey: string;
  createdAt: string;
  updatedAt: string;
}

export interface FeeFollowUpActivityRecord {
  id: string;
  instituteId: string;
  studentId: string;
  eventType: FollowUpActivityType;
  title: string;
  description: string;
  staffUid: string;
  staffName: string;
  previousValue?: Record<string, unknown> | null;
  updatedValue?: Record<string, unknown> | null;
  relatedFollowUpId?: string | null;
  relatedPromiseId?: string | null;
  relatedPaymentId?: string | null;
  relatedRefundId?: string | null;
  createdAt: string;
}

export interface NotificationDeliveryRecord {
  id: string;
  instituteId: string;
  studentId: string;
  recipientUid: string;
  channel: "in_app";
  eventType: string;
  title: string;
  message: string;
  href: string;
  status: "sent" | "failed";
  read: boolean;
  readAt?: string | null;
  error?: string | null;
  idempotencyKey: string;
  createdAt: string;
}

export interface FeeFollowUpDashboardMetrics {
  todayPromisesCount: number;
  todayPromisesAmountPaise: number;
  todayFollowUpsPending: number;
  todayFollowUpsCompleted: number;
  upcomingPromisesCount: number;
  upcomingPromisesAmountPaise: number;
  missedPromisesCount: number;
  missedPromisesAmountPaise: number;
  monthExpectedAmountPaise: number;
  monthRecoveredAmountPaise: number;
  fulfillmentRatePercent: number;
  maturedPromisesCount: number;
  fulfilledPromisesCount: number;
  actionableDueTodayCount: number;
  totalRemainingCourseFeePaise: number;
  totalOverdueFeePaise: number;
}

export interface FeeFollowUpStudentRow {
  studentId: string;
  studentCode: string;
  fullName: string;
  photoUrl?: string | null;
  phone: string;
  guardianPhone?: string | null;
  guardianName?: string | null;
  courseId?: string | null;
  courseName: string;
  batchId?: string | null;
  batchName: string;
  studentStatus: string;
  totalCourseFeePaise: number;
  totalPaidPaise: number;
  remainingFeePaise: number;
  overdueFeePaise: number;
  activePromisedPaise: number;
  latestContactAt?: string | null;
  latestOutcome?: FollowUpCallOutcome | null;
  nextFollowUpDate?: string | null;
  nextPromiseDate?: string | null;
  assignedTo?: string | null;
  assignedToName?: string | null;
  followUpStatus: FollowUpTaskStatus | "never_contacted";
  promiseStatus?: PaymentPromiseStatus | null;
  latestFollowUpId?: string | null;
  activePromiseId?: string | null;
  totalFollowUps: number;
  totalPromises: number;
}

export interface FeeFollowUpCalendarDaySummary {
  date: string; // YYYY-MM-DD
  promiseCount: number;
  expectedAmountPaise: number;
  followUpCount: number;
  missedCount: number;
  items: Array<{
    kind: "promise" | "followup";
    id: string;
    studentId: string;
    studentCode: string;
    studentName: string;
    courseName: string;
    amountPaise?: number;
    status: string;
    assignedToName?: string;
    notes?: string;
  }>;
}

export interface FeeFollowUpReportSummary {
  monthKey: string;
  expectedPaise: number;
  recoveredPaise: number;
  remainingPromisedPaise: number;
  missedPromisedPaise: number;
  fulfillmentRatePercent: number;
  byCourse: Array<{
    courseName: string;
    promises: number;
    promisedPaise: number;
    recoveredPaise: number;
    missedPaise: number;
  }>;
  byBatch: Array<{
    batchName: string;
    promises: number;
    promisedPaise: number;
    recoveredPaise: number;
    missedPaise: number;
  }>;
  byStaff: Array<{
    staffUid: string;
    staffName: string;
    followUps: number;
    promisesCreated: number;
    promisedPaise: number;
    recoveredPaise: number;
  }>;
  byDelayReason: Array<{
    reason: string;
    count: number;
  }>;
}
