"use client";

import { PDFDocument } from "pdf-lib";

/** An image the student added, already converted to PNG or JPEG. */
export interface PlanImage {
  bytes: Uint8Array;
  kind: "png" | "jpg";
  width: number;
  height: number;
  /** Object URL for showing it on screen. */
  url: string;
  name: string;
}

/**
 * One page of the edited logbook: a page of the generated logbook (by its
 * index there) or an image added as a full page.
 */
export type PlanItem =
  | { id: string; kind: "page"; src: number }
  | { id: string; kind: "image"; image: PlanImage };

const A4: [number, number] = [595.28, 841.89];
const MARGIN = 36;

/** The plan for an unedited logbook: every page, in order. */
export function fullPlan(pageCount: number, newId: () => string): PlanItem[] {
  return Array.from({ length: pageCount }, (_, i) => ({ id: newId(), kind: "page" as const, src: i }));
}

/**
 * Builds the edited PDF: pages of `base` in plan order, with image pages
 * inserted. The logbook text can change after editing, since the plan only
 * refers to page positions, not their content.
 */
export async function applyPagePlan(base: Uint8Array, plan: PlanItem[] | null): Promise<Uint8Array> {
  if (!plan) return base;
  const src = await PDFDocument.load(base, { ignoreEncryption: true });
  const out = await PDFDocument.create();
  const count = src.getPageCount();
  for (const item of plan) {
    if (item.kind === "page") {
      if (item.src >= count) continue;
      const [page] = await out.copyPages(src, [item.src]);
      out.addPage(page);
    } else {
      const { image } = item;
      const embedded = image.kind === "png" ? await out.embedPng(image.bytes) : await out.embedJpg(image.bytes);
      const page = out.addPage(A4);
      const dims = embedded.scaleToFit(A4[0] - MARGIN * 2, A4[1] - MARGIN * 2);
      page.drawImage(embedded, { x: (A4[0] - dims.width) / 2, y: (A4[1] - dims.height) / 2, ...dims });
    }
  }
  return out.save();
}
