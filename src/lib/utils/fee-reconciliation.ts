import type { FeePaymentRecord, StudentFeePlanRecord } from "@/types/academic";

export function isPostedFeePayment(payment: {
  status?: string | null | undefined;
}): boolean {
  const s = (payment.status ?? "posted").toLowerCase();
  return s !== "reversed" && s !== "cancelled" && s !== "failed" && s !== "pending";
}

export function isActiveFeeRefund(refund: {
  status?: string | null | undefined;
}): boolean {
  const s = (refund.status ?? "processed").toLowerCase();
  return s !== "cancelled" && s !== "failed";
}

export function reconcileFeePlansWithPayments<
  TPlan extends Pick<
    StudentFeePlanRecord,
    "id" | "totalFeePaise" | "discountPaise" | "paidPaise" | "pendingPaise"
  >,
>(
  plans: TPlan[],
  payments: Pick<FeePaymentRecord, "feePlanId" | "amountPaise" | "status">[],
  refunds: { feePlanId?: string; amountPaise?: number; status?: string | null }[] = []
): {
  reconciledPlans: TPlan[];
  discrepancyCount: number;
  totalCollectedPaise: number;
  totalPendingPaise: number;
} {
  const postedByPlan = new Map<string, number>();
  for (const p of payments) {
    if (!isPostedFeePayment(p)) continue;
    postedByPlan.set(
      p.feePlanId,
      (postedByPlan.get(p.feePlanId) ?? 0) + Math.max(0, Number(p.amountPaise ?? 0))
    );
  }

  const refundedByPlan = new Map<string, number>();
  for (const r of refunds) {
    if (!r.feePlanId || !isActiveFeeRefund(r)) continue;
    refundedByPlan.set(
      r.feePlanId,
      (refundedByPlan.get(r.feePlanId) ?? 0) + Math.max(0, Number(r.amountPaise ?? 0))
    );
  }

  let discrepancyCount = 0;
  let totalCollectedPaise = 0;
  let totalPendingPaise = 0;

  const reconciledPlans = plans.map((plan) => {
    const netPayable = Math.max(0, plan.totalFeePaise - plan.discountPaise);
    const posted = postedByPlan.get(plan.id) ?? 0;
    const refunded = refundedByPlan.get(plan.id) ?? 0;
    const nextPaidPaise = Math.max(0, posted - refunded);
    const nextPendingPaise = Math.max(0, netPayable - nextPaidPaise);

    if (nextPaidPaise !== plan.paidPaise || nextPendingPaise !== plan.pendingPaise) {
      discrepancyCount += 1;
    }

    totalCollectedPaise += nextPaidPaise;
    totalPendingPaise += nextPendingPaise;

    return {
      ...plan,
      paidPaise: nextPaidPaise,
      pendingPaise: nextPendingPaise,
    };
  });

  return {
    reconciledPlans,
    discrepancyCount,
    totalCollectedPaise,
    totalPendingPaise,
  };
}
