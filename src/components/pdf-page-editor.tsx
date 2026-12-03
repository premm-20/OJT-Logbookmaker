"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { PDFDocumentProxy } from "pdfjs-dist";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { SortableContext, arrayMove, rectSortingStrategy, sortableKeyboardCoordinates, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  GripVertical,
  ImagePlus,
  Loader2,
  Plus,
  RotateCcw,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { loadPdfForRendering, normalizeImageForPdf, renderPageToDataUrl } from "@/lib/pdf-render";
import { fullPlan, type PlanItem } from "@/lib/pdf-page-plan";

const THUMB_WIDTH = 180;
const LARGE_WIDTH = 720;
/** Day 1 is the 8th page of the logbook template. */
const FIRST_DAY_INDEX = 7;

interface Props {
  /** The generated logbook, before page edits. */
  basePdf: Uint8Array;
  /** Current edits, or null for the unedited logbook. */
  plan: PlanItem[] | null;
  onChange: (plan: PlanItem[] | null) => void;
  onPreview: () => void;
  onDownload: () => void;
  busy: "download" | "preview" | null;
  dayCount: number;
  onClose: () => void;
}

/**
 * Full-screen page editor for the finished logbook: see every page, delete
 * pages and add images as new pages, then preview or download.
 */
export default function PdfPageEditor({ basePdf, plan, onChange, onPreview, onDownload, busy, dayCount, onClose }: Props) {
  const idCounter = useRef(0);
  const newId = useCallback(() => `p${Date.now().toString(36)}${idCounter.current++}`, []);

  const [renderDoc, setRenderDoc] = useState<PDFDocumentProxy | null>(null);
  const [baseCount, setBaseCount] = useState(0);
  const [loadError, setLoadError] = useState("");
  const [thumbs, setThumbs] = useState<Record<number, string>>({});
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [history, setHistory] = useState<(PlanItem[] | null)[]>([]);
  const [largeIndex, setLargeIndex] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  const [notice, setNotice] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);
  // Where picked images go: after this plan index (-1 = at the start), or null = at the end.
  const insertAfterRef = useRef<number | null>(null);

  // Load the logbook for drawing pages.
  useEffect(() => {
    let cancelled = false;
    let doc: PDFDocumentProxy | null = null;
    loadPdfForRendering(basePdf)
      .then((d) => {
        doc = d;
        if (cancelled) {
          void d.loadingTask.destroy();
          return;
        }
        setRenderDoc(d);
        setBaseCount(d.numPages);
      })
      .catch(() => {
        if (!cancelled) setLoadError("Couldn't open the logbook pages. Please close this and try again.");
      });
    return () => {
      cancelled = true;
      void doc?.loadingTask.destroy();
    };
  }, [basePdf]);

  // Stop the page behind from scrolling while the editor is open.
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  // Escape closes the editor (the large view handles its own Escape).
  const largeOpen = largeIndex !== null;
  useEffect(() => {
    if (largeOpen) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [largeOpen, onClose]);

  // Every page of the unedited logbook, with ids that stay the same.
  const basePages = useMemo(() => {
    let k = 0;
    return fullPlan(baseCount, () => `base${k++}`);
  }, [baseCount]);
  const pages: PlanItem[] = plan ?? basePages;

  // ── Thumbnails, drawn one at a time as tiles scroll into view ──
  const queueRef = useRef<number[]>([]);
  const renderingRef = useRef(false);
  const thumbsRef = useRef<Record<number, string>>({});

  const pump = useCallback(async () => {
    if (renderingRef.current || !renderDoc) return;
    renderingRef.current = true;
    try {
      while (queueRef.current.length) {
        const src = queueRef.current.shift()!;
        if (thumbsRef.current[src]) continue;
        try {
          const url = await renderPageToDataUrl(renderDoc, src + 1, THUMB_WIDTH);
          thumbsRef.current = { ...thumbsRef.current, [src]: url };
          setThumbs(thumbsRef.current);
        } catch {
          // Leave the placeholder.
        }
      }
    } finally {
      renderingRef.current = false;
    }
  }, [renderDoc]);

  const requestThumb = useCallback(
    (src: number) => {
      if (thumbsRef.current[src] || queueRef.current.includes(src)) return;
      queueRef.current.push(src);
      void pump();
    },
    [pump]
  );

  useEffect(() => {
    if (renderDoc && queueRef.current.length) void pump();
  }, [renderDoc, pump]);

  // ── Edits ──
  function flash(text: string) {
    setNotice(text);
    window.setTimeout(() => setNotice((n) => (n === text ? "" : n)), 3000);
  }

  function commit(next: PlanItem[] | null) {
    setHistory((h) => [...h.slice(-30), plan]);
    onChange(next);
  }

  function undo() {
    if (!history.length) return;
    const prev = history[history.length - 1];
    setHistory((h) => h.slice(0, -1));
    setSelected(new Set());
    onChange(prev);
  }

  function resetAll() {
    if (!plan) return;
    if (!window.confirm("Undo all page changes and go back to the original logbook?")) return;
    commit(null);
    setSelected(new Set());
    flash("Back to the original logbook.");
  }

  /** The current pages with stable ids, so edits can refer to them. */
  function editablePages(): PlanItem[] {
    return plan ?? basePages;
  }

  function deleteAt(indexes: number[]) {
    const current = editablePages();
    const drop = new Set(indexes);
    const remaining = current.filter((_, i) => !drop.has(i));
    if (remaining.length === 0) {
      flash("The logbook needs at least one page.");
      return;
    }
    commit(remaining);
    setSelected(new Set());
    setLargeIndex((li) => (li === null ? null : Math.min(li, remaining.length - 1)));
    flash(indexes.length === 1 ? "Page deleted." : `${indexes.length} pages deleted.`);
  }

  function deleteSelected() {
    const indexes = pages.map((p, i) => (selected.has(p.id) ? i : -1)).filter((i) => i >= 0);
    if (!indexes.length) return;
    if (!window.confirm(`Delete ${indexes.length} ${indexes.length === 1 ? "page" : "pages"}?`)) return;
    deleteAt(indexes);
  }

  function toggleSelected(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  // ── Drag to reorder ──
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );
  const [draggingId, setDraggingId] = useState<string | null>(null);

  function handleDragStart(event: DragStartEvent) {
    setDraggingId(String(event.active.id));
  }

  function handleDragEnd(event: DragEndEvent) {
    setDraggingId(null);
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const current = editablePages();
    const from = current.findIndex((p) => p.id === active.id);
    const to = current.findIndex((p) => p.id === over.id);
    if (from < 0 || to < 0) return;
    commit(arrayMove(current, from, to));
    flash(`Page moved to position ${to + 1}.`);
  }

  function pickImages(afterIndex: number | null) {
    insertAfterRef.current = afterIndex;
    fileInputRef.current?.click();
  }

  async function addImages(files: File[]) {
    if (!files.length) return;
    setAdding(true);
    try {
      const added: PlanItem[] = [];
      for (const file of files) {
        const img = await normalizeImageForPdf(file);
        const url = URL.createObjectURL(new Blob([img.bytes as BlobPart], { type: img.kind === "png" ? "image/png" : "image/jpeg" }));
        added.push({ id: newId(), kind: "image", image: { ...img, url, name: file.name } });
      }
      const current = editablePages();
      const after = insertAfterRef.current;
      const at = after === null ? current.length : Math.max(0, Math.min(current.length, after + 1));
      commit([...current.slice(0, at), ...added, ...current.slice(at)]);
      flash(added.length === 1 ? `Image added as page ${at + 1}.` : `${added.length} images added from page ${at + 1}.`);
    } catch (err) {
      flash(err instanceof Error ? err.message : "Couldn't add that image.");
    } finally {
      setAdding(false);
    }
  }

  function labelFor(item: PlanItem): string {
    if (item.kind === "image") return "Your image";
    const day = item.src - FIRST_DAY_INDEX + 1;
    if (day >= 1 && day <= dayCount) return `Day ${day}`;
    if (item.src < FIRST_DAY_INDEX) return item.src === 0 ? "Cover" : "Front pages";
    return "Blank / other";
  }

  const draggingPage = pages.find((p) => p.id === draggingId);
  const draggingThumb = draggingPage ? (draggingPage.kind === "page" ? thumbs[draggingPage.src] : draggingPage.image.url) : undefined;

  const selectedCount = pages.filter((p) => selected.has(p.id)).length;
  const removed = plan ? baseCount - plan.filter((p) => p.kind === "page").length : 0;
  const imagesAdded = plan ? plan.filter((p) => p.kind === "image").length : 0;

  const content = (
    <div className="fixed inset-0 z-50 flex flex-col bg-surface-50" role="dialog" aria-modal="true" aria-labelledby="page-editor-title">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          const files = Array.from(e.target.files || []);
          e.target.value = "";
          void addImages(files);
        }}
      />

      {/* Toolbar */}
      <header className="border-b border-surface-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="min-w-0">
            <h2 id="page-editor-title" className="text-lg font-semibold tracking-tight text-surface-950">Edit pages</h2>
            <p className="text-xs text-surface-600">
              {pages.length} pages
              {removed > 0 && ` · ${removed} deleted`}
              {imagesAdded > 0 && ` · ${imagesAdded} ${imagesAdded === 1 ? "image" : "images"} added`}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => pickImages(null)}
              disabled={adding || !baseCount}
              className="flex h-10 cursor-pointer items-center gap-2 rounded-xl bg-primary-700 px-3.5 text-sm font-semibold text-white hover:bg-primary-800 disabled:opacity-60"
            >
              {adding ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <ImagePlus className="h-4 w-4" aria-hidden />}
              Add images
            </button>
            <button
              type="button"
              onClick={deleteSelected}
              disabled={!selectedCount}
              className="flex h-10 cursor-pointer items-center gap-2 rounded-xl px-3 text-sm font-semibold text-[oklch(0.5_0.18_25)] ring-1 ring-inset ring-surface-200 hover:bg-danger/10 disabled:cursor-default disabled:opacity-40"
            >
              <Trash2 className="h-4 w-4" aria-hidden />
              Delete{selectedCount ? ` ${selectedCount}` : ""}
            </button>
            <button
              type="button"
              onClick={undo}
              disabled={!history.length}
              className="flex h-10 cursor-pointer items-center gap-2 rounded-xl px-3 text-sm font-semibold text-surface-700 hover:bg-surface-100 disabled:cursor-default disabled:opacity-40"
            >
              <Undo2 className="h-4 w-4" aria-hidden />
              Undo
            </button>
            <button
              type="button"
              onClick={resetAll}
              disabled={!plan}
              className="flex h-10 cursor-pointer items-center gap-2 rounded-xl px-3 text-sm font-semibold text-surface-700 hover:bg-surface-100 disabled:cursor-default disabled:opacity-40"
            >
              <RotateCcw className="h-4 w-4" aria-hidden />
              Reset
            </button>
            <span className="mx-1 hidden h-6 w-px bg-surface-200 sm:block" aria-hidden />
            <button
              type="button"
              onClick={onPreview}
              disabled={!!busy}
              className="flex h-10 cursor-pointer items-center gap-2 rounded-xl px-3 text-sm font-semibold text-surface-800 ring-1 ring-inset ring-surface-200 hover:bg-surface-100 disabled:opacity-60"
            >
              {busy === "preview" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Eye className="h-4 w-4" aria-hidden />}
              Preview
            </button>
            <button
              type="button"
              onClick={onDownload}
              disabled={!!busy}
              className="flex h-10 cursor-pointer items-center gap-2 rounded-xl bg-primary-950 px-3.5 text-sm font-semibold text-white hover:bg-primary-900 disabled:opacity-60"
            >
              {busy === "download" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Download className="h-4 w-4" aria-hidden />}
              Download
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close page editor"
              className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-xl text-surface-600 hover:bg-surface-100 hover:text-surface-900"
            >
              <X className="h-5 w-5" aria-hidden />
            </button>
          </div>
        </div>
      </header>

      {/* Pages */}
      <div className="flex-1 overflow-y-auto">
        <div className="mx-auto max-w-7xl px-4 py-5 sm:px-6">
          <p className="mb-4 text-sm text-surface-600">
            Drag a page to move it. Click a page to see it large. Tick pages and press Delete, or use the buttons on a page. The <Plus className="inline h-3.5 w-3.5" aria-label="plus" /> button adds an image right after that page. Your edits are kept if you change the day text later.
          </p>
          {loadError && <p className="rounded-xl bg-danger/10 px-3.5 py-3 text-sm font-medium text-[oklch(0.45_0.16_25)]">{loadError}</p>}
          {!baseCount && !loadError && (
            <p className="flex items-center gap-2 text-sm text-surface-600">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Opening the logbook pages...
            </p>
          )}
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragStart={handleDragStart}
            onDragEnd={handleDragEnd}
            onDragCancel={() => setDraggingId(null)}
          >
          <SortableContext items={pages.map((p) => p.id)} strategy={rectSortingStrategy}>
          <ol className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
            {pages.map((item, i) => (
              <PageTile
                key={item.id}
                item={item}
                index={i}
                label={labelFor(item)}
                thumb={item.kind === "page" ? thumbs[item.src] : item.image.url}
                selected={selected.has(item.id)}
                onVisible={() => item.kind === "page" && requestThumb(item.src)}
                onOpen={() => setLargeIndex(i)}
                onToggle={() => toggleSelected(item.id)}
                onDelete={() => deleteAt([i])}
                onAddAfter={() => pickImages(i)}
              />
            ))}
          </ol>
          </SortableContext>
          <DragOverlay>
            {draggingPage ? (
              <div className="aspect-[210/297] w-full scale-105 overflow-hidden rounded-xl bg-white shadow-2xl ring-2 ring-primary-600">
                {draggingThumb ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={draggingThumb} alt="" className={cn("h-full w-full", draggingPage.kind === "image" ? "object-contain p-2" : "object-cover")} />
                ) : (
                  <div className="h-full bg-surface-100" />
                )}
              </div>
            ) : null}
          </DragOverlay>
          </DndContext>
        </div>
      </div>

      {notice && (
        <div role="status" className="pointer-events-none fixed bottom-5 left-1/2 z-[60] -translate-x-1/2 rounded-xl bg-surface-950 px-4 py-2.5 text-sm font-medium text-white shadow-lg">
          {notice}
        </div>
      )}

      {largeIndex !== null && pages[largeIndex] && (
        <LargePage
          item={pages[largeIndex]}
          index={largeIndex}
          total={pages.length}
          label={labelFor(pages[largeIndex])}
          renderDoc={renderDoc}
          onPrev={() => setLargeIndex((i) => Math.max(0, (i ?? 0) - 1))}
          onNext={() => setLargeIndex((i) => Math.min(pages.length - 1, (i ?? 0) + 1))}
          onDelete={() => {
            if (window.confirm(`Delete page ${largeIndex + 1}?`)) deleteAt([largeIndex]);
          }}
          onClose={() => setLargeIndex(null)}
        />
      )}
    </div>
  );

  return createPortal(content, document.body);
}

function PageTile({
  item,
  index,
  label,
  thumb,
  selected,
  onVisible,
  onOpen,
  onToggle,
  onDelete,
  onAddAfter,
}: {
  item: PlanItem;
  index: number;
  label: string;
  thumb?: string;
  selected: boolean;
  onVisible: () => void;
  onOpen: () => void;
  onToggle: () => void;
  onDelete: () => void;
  onAddAfter: () => void;
}) {
  const ref = useRef<HTMLLIElement | null>(null);
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: item.id });
  const setRefs = useCallback(
    (el: HTMLLIElement | null) => {
      ref.current = el;
      setNodeRef(el);
    },
    [setNodeRef]
  );
  const visibleRef = useRef(onVisible);
  useEffect(() => {
    visibleRef.current = onVisible;
  }, [onVisible]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          visibleRef.current();
          observer.disconnect();
        }
      },
      { rootMargin: "300px" }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <li
      ref={setRefs}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn("group touch-manipulation", isDragging && "opacity-30")}
      {...attributes}
      {...listeners}
    >
      <div
        className={cn(
          "relative overflow-hidden rounded-xl bg-white ring-1 transition-shadow",
          selected ? "ring-2 ring-primary-600" : "ring-surface-200 hover:shadow-md"
        )}
      >
        <button type="button" onClick={onOpen} className="block w-full cursor-zoom-in" aria-label={`View page ${index + 1} large`}>
          <div className="aspect-[210/297] w-full bg-white">
            {thumb ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={thumb}
                alt={`Page ${index + 1}`}
                className={cn("h-full w-full", item.kind === "image" ? "object-contain p-2" : "object-cover")}
              />
            ) : (
              <div className="flex h-full items-center justify-center bg-surface-100">
                <Loader2 className="h-5 w-5 animate-spin text-surface-400" aria-hidden />
              </div>
            )}
          </div>
        </button>

        <label className="absolute left-2 top-2 flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg bg-white/95 shadow ring-1 ring-surface-200">
          <input type="checkbox" checked={selected} onChange={onToggle} className="h-4 w-4 cursor-pointer accent-primary-700" aria-label={`Select page ${index + 1}`} />
        </label>

        <div className="absolute right-2 top-2 flex gap-1 opacity-100 transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
          <button
            type="button"
            onClick={onAddAfter}
            title="Add an image after this page"
            aria-label={`Add an image after page ${index + 1}`}
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg bg-white/95 text-primary-700 shadow ring-1 ring-surface-200 hover:bg-primary-50"
          >
            <Plus className="h-4 w-4" aria-hidden />
          </button>
          <button
            type="button"
            onClick={onDelete}
            title="Delete this page"
            aria-label={`Delete page ${index + 1}`}
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg bg-white/95 text-[oklch(0.5_0.18_25)] shadow ring-1 ring-surface-200 hover:bg-danger/10"
          >
            <Trash2 className="h-4 w-4" aria-hidden />
          </button>
        </div>
      </div>
      <div className="mt-1.5 flex items-baseline justify-between gap-2 px-0.5">
        <span className="flex items-center gap-1 font-mono text-xs font-semibold text-surface-800">
          <GripVertical className="h-3.5 w-3.5 cursor-grab text-surface-400" aria-hidden />
          {index + 1}
        </span>
        <span className={cn("truncate text-xs", item.kind === "image" ? "font-semibold text-primary-700" : "text-surface-500")}>{label}</span>
      </div>
    </li>
  );
}

function LargePage({
  item,
  index,
  total,
  label,
  renderDoc,
  onPrev,
  onNext,
  onDelete,
  onClose,
}: {
  item: PlanItem;
  index: number;
  total: number;
  label: string;
  renderDoc: PDFDocumentProxy | null;
  onPrev: () => void;
  onNext: () => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  // Rendered image tagged with its page, so a stale one is never shown.
  const [rendered, setRendered] = useState<{ src: number; url: string } | null>(null);
  const src = item.kind === "page" ? item.src : -1;
  const url = rendered?.src === src ? rendered.url : null;

  useEffect(() => {
    if (src < 0 || !renderDoc) return;
    let cancelled = false;
    renderPageToDataUrl(renderDoc, src + 1, LARGE_WIDTH)
      .then((u) => {
        if (!cancelled) setRendered({ src, url: u });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [src, renderDoc]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowLeft") onPrev();
      else if (e.key === "ArrowRight") onNext();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, onPrev, onNext]);

  const shown = item.kind === "image" ? item.image.url : url;

  return (
    <div className="fixed inset-0 z-[70] flex flex-col bg-surface-950/90" onClick={onClose}>
      <div className="flex items-center justify-between gap-3 px-4 py-3 text-white" onClick={(e) => e.stopPropagation()}>
        <p className="text-sm font-semibold">
          Page {index + 1} of {total} <span className="font-normal text-white/70">· {label}</span>
        </p>
        <div className="flex items-center gap-1">
          <button type="button" onClick={onDelete} className="flex h-9 cursor-pointer items-center gap-2 rounded-lg px-3 text-sm font-semibold hover:bg-white/10">
            <Trash2 className="h-4 w-4" aria-hidden /> Delete
          </button>
          <button type="button" onClick={onClose} aria-label="Close" className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg hover:bg-white/10">
            <X className="h-5 w-5" aria-hidden />
          </button>
        </div>
      </div>
      <div className="relative flex min-h-0 flex-1 items-center justify-center px-14 pb-6">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onPrev();
          }}
          disabled={index === 0}
          aria-label="Previous page"
          className="absolute left-3 flex h-10 w-10 cursor-pointer items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20 disabled:opacity-30"
        >
          <ChevronLeft className="h-5 w-5" aria-hidden />
        </button>
        <div className="flex h-full max-h-full items-center justify-center" onClick={(e) => e.stopPropagation()}>
          {shown ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={shown} alt={`Page ${index + 1}`} className="max-h-full max-w-full rounded bg-white object-contain shadow-2xl" />
          ) : (
            <Loader2 className="h-8 w-8 animate-spin text-white/70" aria-hidden />
          )}
        </div>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onNext();
          }}
          disabled={index === total - 1}
          aria-label="Next page"
          className="absolute right-3 flex h-10 w-10 cursor-pointer items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20 disabled:opacity-30"
        >
          <ChevronRight className="h-5 w-5" aria-hidden />
        </button>
      </div>
    </div>
  );
}
