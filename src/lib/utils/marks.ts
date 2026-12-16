/**
 * Normalizes raw marks input strings:
 * - Allows empty string "" (blank field)
 * - Strips non-digit characters (prevents negatives/decimals)
 * - Normalizes leading zeros ("089" -> "89", "00" -> "0", "0" -> "0")
 */
export function normalizeMarksInput(raw: string): string {
  const digits = raw.replace(/\D+/g, "");
  if (digits === "") return "";
  return digits.replace(/^0+(?=\d)/, "");
}

export function validateSubjectMarksEntry(params: {
  subjectName: string;
  theoryMax: number;
  labMax: number;
  theoryObtainedRaw: string;
  labObtainedRaw: string;
}):
  | { ok: true; theoryObtained: number; labObtained: number }
  | { ok: false; error: string } {
  const tTrim = params.theoryObtainedRaw.trim();
  const lTrim = params.labObtainedRaw.trim();

  if (params.theoryMax > 0 && tTrim === "") {
    return {
      ok: false,
      error: `Please enter Theory marks for "${params.subjectName}".`,
    };
  }
  if (params.labMax > 0 && lTrim === "") {
    return {
      ok: false,
      error: `Please enter Lab/Practical marks for "${params.subjectName}".`,
    };
  }

  const tVal = tTrim === "" ? 0 : Number(tTrim);
  const lVal = lTrim === "" ? 0 : Number(lTrim);

  if (!Number.isInteger(tVal) || tVal < 0) {
    return {
      ok: false,
      error: `Invalid Theory marks for "${params.subjectName}".`,
    };
  }
  if (!Number.isInteger(lVal) || lVal < 0) {
    return {
      ok: false,
      error: `Invalid Lab marks for "${params.subjectName}".`,
    };
  }
  if (tVal > params.theoryMax) {
    return {
      ok: false,
      error: `Theory marks (${tVal}) cannot exceed ${params.theoryMax} for "${params.subjectName}".`,
    };
  }
  if (lVal > params.labMax) {
    return {
      ok: false,
      error: `Lab marks (${lVal}) cannot exceed ${params.labMax} for "${params.subjectName}".`,
    };
  }

  return { ok: true, theoryObtained: tVal, labObtained: lVal };
}

export interface AutoAllocatedSubjectMarks {
  subjectName: string;
  theoryMax: number;
  labMax: number;
  theoryObtained: string;
  labObtained: string;
}

function deterministicOffset(seed: string, maxVal: number): number {
  if (maxVal <= 2) return 0;
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  // Spread within roughly [-5%, +5%] of maxVal (at least +/- 1 when maxVal >= 10)
  const spread = Math.max(maxVal >= 10 ? 2 : 1, Math.round(maxVal * 0.05));
  const span = spread * 2 + 1;
  return (Math.abs(hash) % span) - spread;
}

/**
 * Deterministically allocates subject-wise Theory & Practical marks to match
 * `targetPercentage` (within <= 1 percentage point) without exceeding any max limit,
 * while producing natural subject-wise and theory/practical variation.
 */
export function allocateMarksByTargetPercentage(
  subjects: { subjectName: string; theoryMax: number; labMax: number }[],
  targetPercentage: number
):
  | {
      ok: true;
      rows: AutoAllocatedSubjectMarks[];
      totalObtained: number;
      totalMax: number;
      actualPercentage: number;
    }
  | { ok: false; error: string } {
  if (
    !Number.isFinite(targetPercentage) ||
    targetPercentage < 0 ||
    targetPercentage > 100
  ) {
    return { ok: false, error: "Target percentage must be between 0 and 100." };
  }
  if (subjects.length === 0) {
    return { ok: false, error: "No subjects available for marks allocation." };
  }

  const totalMax = subjects.reduce((sum, s) => sum + s.theoryMax + s.labMax, 0);
  if (totalMax <= 0) {
    return { ok: false, error: "Total maximum marks must be greater than 0." };
  }

  const targetTotal = Math.round((targetPercentage / 100) * totalMax);
  const ratio = targetTotal / totalMax;

  const theoryVals = subjects.map((s, idx) => {
    if (targetTotal === 0) return 0;
    if (targetTotal === totalMax) return s.theoryMax;
    const base = Math.round(s.theoryMax * ratio);
    const delta =
      subjects.length > 1
        ? deterministicOffset(`T:${idx}:${s.subjectName}:${targetTotal}`, s.theoryMax)
        : 0;
    return Math.min(s.theoryMax, Math.max(0, base + delta));
  });

  const labVals = subjects.map((s, idx) => {
    if (targetTotal === 0) return 0;
    if (targetTotal === totalMax) return s.labMax;
    const base = Math.round(s.labMax * ratio);
    const delta =
      subjects.length > 1
        ? deterministicOffset(`L:${idx}:${s.subjectName}:${targetTotal}`, s.labMax)
        : 0;
    return Math.min(s.labMax, Math.max(0, base + delta));
  });

  let currentTotal =
    theoryVals.reduce((a, b) => a + b, 0) + labVals.reduce((a, b) => a + b, 0);

  let guard = 0;
  let cursor = 0;
  while (currentTotal !== targetTotal && guard < totalMax * 3) {
    guard += 1;
    let changed = false;
    for (let step = 0; step < subjects.length && currentTotal !== targetTotal; step++) {
      const i = (cursor + step) % subjects.length;
      const sub = subjects[i]!;
      const preferTheoryFirst = (i + guard) % 2 === 0;
      if (currentTotal < targetTotal) {
        if (preferTheoryFirst && (theoryVals[i] ?? 0) < sub.theoryMax) {
          theoryVals[i] = (theoryVals[i] ?? 0) + 1;
          currentTotal += 1;
          changed = true;
        } else if ((labVals[i] ?? 0) < sub.labMax) {
          labVals[i] = (labVals[i] ?? 0) + 1;
          currentTotal += 1;
          changed = true;
        } else if ((theoryVals[i] ?? 0) < sub.theoryMax) {
          theoryVals[i] = (theoryVals[i] ?? 0) + 1;
          currentTotal += 1;
          changed = true;
        }
      } else {
        if (preferTheoryFirst && (theoryVals[i] ?? 0) > 0) {
          theoryVals[i] = (theoryVals[i] ?? 0) - 1;
          currentTotal -= 1;
          changed = true;
        } else if ((labVals[i] ?? 0) > 0) {
          labVals[i] = (labVals[i] ?? 0) - 1;
          currentTotal -= 1;
          changed = true;
        } else if ((theoryVals[i] ?? 0) > 0) {
          theoryVals[i] = (theoryVals[i] ?? 0) - 1;
          currentTotal -= 1;
          changed = true;
        }
      }
    }
    cursor = (cursor + 1) % subjects.length;
    if (!changed) break;
  }

  const actualPercentage = Math.round((currentTotal / totalMax) * 10000) / 100;
  return {
    ok: true,
    rows: subjects.map((s, idx) => ({
      subjectName: s.subjectName,
      theoryMax: s.theoryMax,
      labMax: s.labMax,
      theoryObtained: String(theoryVals[idx] ?? 0),
      labObtained: String(labVals[idx] ?? 0),
    })),
    totalObtained: currentTotal,
    totalMax,
    actualPercentage,
  };
}
