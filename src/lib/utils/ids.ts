import { randomBytes } from "crypto";

export function generateId(prefix: string): string {
  const token = randomBytes(6).toString("hex").toUpperCase();
  return `${prefix}_${token}`;
}

export function generateVerificationId(prefix: "VER" | "MSV"): string {
  const token = randomBytes(8).toString("hex").toUpperCase();
  return `${prefix}_${token}`;
}

export function generateInstituteCode(name: string): string {
  const cleaned = name
    .replace(/[^a-zA-Z0-9]/g, "")
    .toUpperCase()
    .slice(0, 4)
    .padEnd(3, "X");
  const suffix = randomBytes(2).toString("hex").toUpperCase();
  return `INS-${cleaned}-${suffix}`;
}

export function generateStudentCode(instituteNameOrCode: string): string {
  const letters = instituteNameOrCode
    .toUpperCase()
    .replace(/[^A-Z]/g, "")
    .slice(0, 3)
    .padEnd(3, "X");
  const num = String(Math.floor(1000000 + Math.random() * 9000000));
  return `${letters}${num}`;
}
