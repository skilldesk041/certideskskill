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
