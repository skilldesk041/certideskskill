import { NextRequest } from "next/server";
import { PDFDocument, StandardFonts } from "pdf-lib";
import * as XLSX from "xlsx";
import { z } from "zod";
import { requireSessionUser } from "@/lib/security/session";
import { handleApiError, jsonError, jsonOk } from "@/lib/utils/api-response";
import { udharInput, type Posting } from "@/lib/udhar";
import {
  readUdhar,
  udharInstitute,
  udharPersonRef,
  writeUdhar,
} from "@/services/udhar.service";

const querySchema = z.object({
  person: z
    .string()
    .regex(/^[\w-]{1,150}$/)
    .optional(),
  transactionAfter: z.string().uuid().optional(),
  after: z
    .string()
    .regex(/^[\w-]{1,150}$/)
    .optional(),
  proof: z.string().uuid().optional(),
  history: z
    .string()
    .regex(/^[\w-]{1,150}$/)
    .optional(),
  format: z.enum(["xlsx", "pdf"]).optional(),
  from: z.string().date().optional(),
  to: z.string().date().optional(),
});

export async function GET(request: NextRequest) {
  try {
    const actor = await requireSessionUser("institute");
    const query = request.nextUrl.searchParams;
    const parsed = querySchema.safeParse(Object.fromEntries(query));
    if (!parsed.success)
      return jsonError(400, "INVALID_QUERY", "Invalid ledger filters.");
    const { person, proof, history, format, from, to } = parsed.data;
    if (person && history) {
      const institute = await udharInstitute(actor);
      const rows = await udharPersonRef(institute.id, person)
        .collection("followups")
        .doc(history)
        .collection("history")
        .orderBy("updatedAt", "desc")
        .limit(100)
        .get();
      return jsonOk(rows.docs.map((row) => row.data()));
    }
    if (person && (proof || format)) {
      const institute = await udharInstitute(
        actor,
        format ? "udhar:export" : "udhar:read"
      );
      const ref = udharPersonRef(institute.id, person);
      if (proof) {
        const data = (
          await ref
            .collection("transactions")
            .doc(proof)
            .collection("attachments")
            .doc("proof")
            .get()
        ).get("data") as string | undefined;
        const match = data?.match(/^data:(image\/(?:png|jpeg|webp));base64,(.+)$/);
        if (!match) return jsonError(404, "NOT_FOUND", "Attachment not found.");
        return new Response(Buffer.from(match[2]!, "base64"), {
          headers: {
            "Content-Type": match[1]!,
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
          },
        });
      }
      let entries = ref.collection("transactions").orderBy("date");
      if (from) entries = entries.startAt(from);
      if (to) entries = entries.endAt(to);
      const [profile, snapshot] = await Promise.all([
        ref.get(),
        entries.limit(2001).get(),
      ]);
      if (!profile.exists) return jsonError(404, "NOT_FOUND", "Person not found.");
      if (snapshot.size > 2000)
        return jsonError(
          413,
          "EXPORT_LIMIT",
          "Choose a narrower date range (up to 2,000 entries)."
        );
      const rows = snapshot.docs
        .map((d) => d.data() as Posting)
        .map((e) => ({
          Date: e.date,
          Type: e.type,
          Amount: e.amount / 100,
          "Receivable change": e.receivableDelta / 100,
          Method: e.method,
          Reference: e.reference,
          Notes: e.notes,
        }));
      if (format === "xlsx") {
        const workbook = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(
          workbook,
          XLSX.utils.json_to_sheet(rows),
          "Account statement"
        );
        const bytes = XLSX.write(workbook, {
          bookType: "xlsx",
          type: "buffer",
        }) as Buffer;
        return new Response(new Uint8Array(bytes), {
          headers: {
            "Content-Type":
              "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            "Content-Disposition": 'attachment; filename="udhar-statement.xlsx"',
            "Cache-Control": "no-store",
          },
        });
      }
      const pdf = await PDFDocument.create(),
        font = await pdf.embedFont(StandardFonts.Helvetica);
      const printable = (value: unknown) =>
        String(value ?? "")
          .normalize("NFKD")
          .replace(/[^\x20-\x7e]/g, "?");
      let page = pdf.addPage([595, 842]),
        y = 800;
      function line(value: string, size = 10) {
        const words = printable(value).match(/.{1,100}/g) ?? [""];
        for (const word of words) {
          if (y < 42) {
            page = pdf.addPage([595, 842]);
            y = 800;
          }
          page.drawText(word, { x: 35, y, size, font });
          y -= size + 5;
        }
      }
      line("Udhar Khata | Account statement", 16);
      line(profile.get("name") + " | " + profile.get("mobile"));
      line((from || "From first transaction") + " to " + (to || "latest transaction"));
      for (const row of rows) {
        line(
          row.Date +
            "   " +
            row.Type +
            "   INR " +
            row.Amount.toFixed(2) +
            "   " +
            row.Method +
            "   " +
            row.Reference
        );
        if (row.Notes) line(row.Notes, 9);
      }
      return new Response(Buffer.from(await pdf.save()), {
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": 'inline; filename="udhar-statement.pdf"',
          "Cache-Control": "no-store",
        },
      });
    }
    return jsonOk(await readUdhar(actor, query), 200);
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const actor = await requireSessionUser("institute");
    if (Number(request.headers.get("content-length")) > 400000)
      return jsonError(413, "REQUEST_TOO_LARGE", "Attachment is too large.");
    const body = await request.text();
    if (body.length > 400000)
      return jsonError(413, "REQUEST_TOO_LARGE", "Attachment is too large.");
    const data = udharInput.safeParse(JSON.parse(body));
    if (!data.success)
      return jsonError(
        400,
        "INVALID_INPUT",
        data.error.issues[0]?.message || "Invalid request."
      );
    return jsonOk(await writeUdhar(actor, data.data), 201);
  } catch (error) {
    if (error instanceof SyntaxError)
      return jsonError(400, "INVALID_JSON", "Invalid request.");
    return handleApiError(error);
  }
}
