import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib";
import { formatDateLong } from "@/lib/utils";

/**
 * Stamps a student's profile and daily entries onto the official logbook
 * template. Runs in the browser (so big PDFs never pass through a Vercel
 * function, which caps bodies at 4.5 MB) and on the server.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */

export interface SingleDayEntry {
  dayNumber?: number;
  date: string;
  startTime: string;
  endTime: string;
  department: string;
  designation: string;
  mySpace: string;
  tasksCarriedOut: string;
  keyLearningObservations: string;
  toolsTechnologyUsed: string;
  specialAchievements: string;
}

export interface ProfileData {
  learner_name?: string;
  registration_number?: string;
  program_name?: string;
  semester?: string;
  location?: string;
  industry_partner_name?: string;
  ojt_start_date?: string;
  phone_number?: string;
  email_id?: string;
}

function wrapText(text: string, font: any, size: number, maxWidth: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let currentLine = "";

  for (const word of words) {
    const testLine = currentLine ? currentLine + " " + word : word;
    const width = font.widthOfTextAtSize(testLine, size);
    if (width <= maxWidth) {
      currentLine = testLine;
    } else {
      if (currentLine) lines.push(currentLine);
      currentLine = word;
    }
  }
  if (currentLine) lines.push(currentLine);
  return lines;
}

/**
 * Draws text inside one box of a day page. `top` is where the box's blue
 * header ends and `bottom` where the box ends, both in points from the top
 * of the page (measured from the template). Text starts below the header and
 * shrinks until every line fits above the bottom edge.
 */
function drawBoxText(page: any, text: string, font: any, x: number, width: number, top: number, bottom: number) {
  if (!text || !text.trim()) return;
  const { height } = page.getSize();
  const rawLines = text.split(/\r?\n/);
  const LINE_RATIO = 17 / 12.5;

  let size = 12.5;
  let lines: string[] = [];
  for (; size >= 6.5; size = +(size - 0.25).toFixed(2)) {
    lines = rawLines.flatMap((line) => wrapText(line, font, size, width));
    const firstBaseline = top + size * 0.8 + 4;
    const lastBaseline = firstBaseline + (lines.length - 1) * size * LINE_RATIO;
    if (lastBaseline + size * 0.25 + 3 <= bottom) break;
  }
  size = Math.max(size, 6.5);
  const lineHeight = size * LINE_RATIO;
  let baseline = top + size * 0.8 + 4;
  for (const line of lines) {
    // Even at the smallest size, never draw past the box.
    if (baseline + size * 0.25 + 3 > bottom) break;
    page.drawText(line, { x, y: height - baseline, size, font, color: rgb(0.12, 0.15, 0.2) });
    baseline += lineHeight;
  }
}

/** Right end of the answer lines on the Learner's Details page. */
const LINE_END = 496;

/** Largest size, up to `preferred`, at which `text` fits in `maxWidth` points (never below 6). */
function fitFontSize(text: string, font: PDFFont, preferred: number, maxWidth: number): number {
  let size = preferred;
  while (size > 6 && font.widthOfTextAtSize(text, size) > maxWidth) size -= 0.25;
  return size;
}

/** Long values shrink on one line; only below this size are they split over two lines. */
const MIN_ONE_LINE_SIZE = 6.5;
/** Largest size for a value split over two lines (both must fit in one row). */
const TWO_LINE_MAX_SIZE = 9.5;

/** Splits text at the space that makes the two halves closest in width. */
function splitInTwo(text: string, font: PDFFont): [string, string] {
  const words = text.split(" ");
  let best: [string, string] = [text, ""];
  let bestDiff = Infinity;
  for (let i = 1; i < words.length; i++) {
    const a = words.slice(0, i).join(" ");
    const b = words.slice(i).join(" ");
    const diff = Math.abs(font.widthOfTextAtSize(a, 10) - font.widthOfTextAtSize(b, 10));
    if (diff < bestDiff) {
      bestDiff = diff;
      best = [a, b];
    }
  }
  return best;
}

function formatTimeAMPM(timeStr: string): string {
  if (!timeStr) return "";
  const cleaned = timeStr.trim();
  const match = cleaned.match(/^(\d{1,2}):(\d{2})(?:\s*(AM|PM))?$/i);
  if (!match) return timeStr;

  const hours = parseInt(match[1], 10);
  const minutes = match[2].padStart(2, "0");
  const period = match[3]?.toUpperCase();

  if (period) {
    return `${String(hours).padStart(2, "0")}:${minutes} ${period}`;
  }

  const derivedPeriod = hours >= 12 ? "PM" : "AM";
  const displayHours = hours % 12 || 12;
  return `${String(displayHours).padStart(2, "0")}:${minutes} ${derivedPeriod}`;
}

// Symbols the PDF fonts can't draw, with plain stand-ins. Anything else they
// can't draw (emoji, other scripts) is left out rather than failing the PDF.
const SYMBOL_STAND_INS: Record<string, string> = {
  "→": "->", "➡": "->", "⇒": "=>", "←": "<-", "⇐": "<=", "↔": "<->",
  "↑": "^", "↓": "v", "₹": "Rs.", "≤": "<=", "≥": ">=", "≠": "!=",
  "≈": "~", "✓": "", "✔": "", "✅": "", "☑": "", "❌": "x", "✗": "x",
  "●": "•", "▪": "•", "◦": "-", "‣": "-", "⁃": "-",
  " ": " ", " ": " ", "​": "", "‌": "", "‍": "", "﻿": "", "\t": " ",
};

/** Text the PDF's standard fonts (WinAnsi) can draw. */
function pdfSafeText(text: string, drawable: Set<number>): string {
  let out = "";
  for (const ch of text.normalize("NFKC")) {
    if (ch === "\n" || ch === "\r") {
      out += ch;
      continue;
    }
    const standIn = SYMBOL_STAND_INS[ch];
    if (standIn !== undefined) {
      out += standIn;
      continue;
    }
    if (drawable.has(ch.codePointAt(0)!)) out += ch;
  }
  // Tidy spaces left where characters were dropped, keeping line breaks.
  return out.replace(/ {2,}/g, " ").replace(/ +\n/g, "\n");
}

/** A copy of `obj` with every string field made safe for the PDF fonts. */
function withPdfSafeStrings<T extends object>(obj: T, drawable: Set<number>): T {
  const copy = { ...obj } as Record<string, unknown>;
  for (const [key, value] of Object.entries(copy)) {
    if (typeof value === "string") copy[key] = pdfSafeText(value, drawable);
  }
  return copy as T;
}

export async function stampLogbook(
  templateBytes: ArrayBuffer | Uint8Array,
  options: { mode?: "single" | "complete"; entries?: SingleDayEntry[]; profile?: ProfileData }
): Promise<Uint8Array> {
  const srcDoc = await PDFDocument.load(templateBytes);
  const font = await srcDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await srcDoc.embedFont(StandardFonts.HelveticaBold);

  // Pasted notes often hold arrows, ticks, emoji or the rupee sign, which the
  // standard fonts can't draw; pdf-lib throws on them and no PDF is made.
  const drawable = new Set([...font.getCharacterSet()].filter((c) => fontBold.getCharacterSet().includes(c)));
  const mode = options.mode ?? "complete";
  const entries = (options.entries ?? []).map((e) => withPdfSafeStrings(e, drawable));
  const profile = options.profile ? withPdfSafeStrings(options.profile, drawable) : undefined;

  // Track which pages to include in the output PDF
  const pagesToExport: number[] = [];

  // Stamp Profile on Page 3 (index 2) if profile data provided
  if (profile && (profile.learner_name || profile.registration_number || mode === "complete")) {
    const page3 = srcDoc.getPage(2);
    const { height } = page3.getSize();

    // Each value starts at its usual size and shrinks until it fits the
    // space before the next label or the end of the line (x = 496).
    const ink = rgb(0.05, 0.05, 0.15);
    // Long values shrink to fit one line; extremely long ones go on two lines.
    const put = (text: string | undefined, x: number, fromTop: number, size: number, right: number, canWrap = false) => {
      const value = (text || "").trim().replace(/\s+/g, " ");
      if (!value) return;
      const width = right - x;
      const oneLine = fitFontSize(value, fontBold, size, width);
      const y = height - fromTop;
      if (!canWrap || oneLine >= MIN_ONE_LINE_SIZE || !value.includes(" ")) {
        page3.drawText(value, { x, y, size: oneLine, font: fontBold, color: ink });
        return;
      }
      const [first, second] = splitInTwo(value, fontBold);
      const twoLine = Math.min(fitFontSize(first, fontBold, TWO_LINE_MAX_SIZE, width), fitFontSize(second, fontBold, TWO_LINE_MAX_SIZE, width));
      page3.drawText(first, { x, y: y + twoLine + 1, size: twoLine, font: fontBold, color: ink });
      page3.drawText(second, { x, y, size: twoLine, font: fontBold, color: ink });
    };

    put(profile.learner_name, 175, 553, 11.5, LINE_END, true);
    put(profile.registration_number, 175, 583, 11, 312);
    if (profile.ojt_start_date) put(formatDateLong(profile.ojt_start_date) || profile.ojt_start_date, 375, 583, 10.5, LINE_END);
    put(profile.program_name, 175, 613, 11, LINE_END, true);
    put(profile.semester, 140, 643, 11, 196);
    put(profile.location, 247, 643, 11, LINE_END, true);
    put(profile.industry_partner_name, 202, 673, 11, LINE_END, true);
    put(profile.phone_number, 140, 755, 11.5, 272);
    put(profile.email_id, 325, 755, 11.5, 454);

    if (mode === "complete") {
      pagesToExport.push(2);
    }
  }

  // Stamp each entry onto its corresponding Day page
  for (const entry of entries) {
    // Day 1 starts on page index 7 (Page 8 in document)
    let dayNum = entry.dayNumber || 1;
    if (dayNum < 1) dayNum = 1;
    if (dayNum > 76) dayNum = 76;

    const pageIndex = 7 + (dayNum - 1);
    if (pageIndex >= srcDoc.getPageCount()) continue;

    const page = srcDoc.getPage(pageIndex);
    const { height } = page.getSize();

    // Top metadata (Bold 11.5pt, clearly elevated above dashed lines, AM/PM formatted)
    // Top metadata (Bold 10.5pt, resting cleanly above dashed lines, AM/PM formatted)
    const yTop = height - 95;
    const yDept = height - 121;

    if (entry.date) {
      const displayDate = formatDateLong(entry.date);
      page.drawText(displayDate, { x: 86, y: yTop, size: 11.5, font: fontBold, color: rgb(0.05, 0.05, 0.15) });
    }
    if (entry.startTime) {
      const formattedStart = formatTimeAMPM(entry.startTime);
      page.drawText(formattedStart, { x: 372, y: yTop, size: 11.5, font: fontBold, color: rgb(0.05, 0.05, 0.15) });
    }
    if (entry.endTime) {
      const formattedEnd = formatTimeAMPM(entry.endTime);
      page.drawText(formattedEnd, { x: 474, y: yTop, size: 11.5, font: fontBold, color: rgb(0.05, 0.05, 0.15) });
    }
    if (entry.department) {
      page.drawText(entry.department, { x: 128, y: yDept, size: 11, font: fontBold, color: rgb(0.05, 0.05, 0.15) });
    }
    if (entry.designation) {
      page.drawText(entry.designation, { x: 382, y: yDept, size: 11, font: fontBold, color: rgb(0.05, 0.05, 0.15) });
    }

    // Box 1: My Space (Clean readable 10.5pt, line-height 14.5, fits comfortably inside vector bounds)
    drawBoxText(page, entry.mySpace, font, 52, 485, 172, 332.9);

    // Box 2: Tasks Carried Out Today
    drawBoxText(page, entry.tasksCarriedOut, font, 52, 485, 368.3, 488.1);

    // Box 3: Key Learnings / Observations
    drawBoxText(page, entry.keyLearningObservations, font, 52, 485, 526.3, 596.9);

    // Box 4: Tools, Equipment, Technology or Techniques Used
    drawBoxText(page, entry.toolsTechnologyUsed, font, 52, 255, 650.9, 780.9);

    // Box 5: Special Achievements
    drawBoxText(page, entry.specialAchievements, font, 323, 218, 650.9, 780.9);

    if (!pagesToExport.includes(pageIndex)) {
      pagesToExport.push(pageIndex);
    }
  }

  // Always return the COMPLETE 90-page original logbook with filled text stamped on respective pages
  // All other pages (cover, guidelines, other days, feedback) are kept as original empty pages
  // The complete 90-page logbook, with the filled pages stamped.
  void pagesToExport;
  return srcDoc.save();
}
