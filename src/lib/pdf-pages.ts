import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

export async function renderPdfPages(
  file: File,
  options: {
    maxPages?: number;
    scale?: number;
    /** Called after each page is rendered, so the screen can count them. */
    onPage?: (rendered: number, total: number) => void;
  } = {},
): Promise<Blob[]> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  const documentTask = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  const pdf = await documentTask.promise;
  const images: Blob[] = [];
  const totalToRender = options.maxPages ? Math.min(pdf.numPages, options.maxPages) : pdf.numPages;
  const scale = options.scale ?? 1.5;

  try {
    for (let pageNumber = 1; pageNumber <= totalToRender; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement("canvas");
      const context = canvas.getContext("2d");
      if (!context) throw new Error("This browser could not prepare a PDF page.");
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      await page.render({ canvas, canvasContext: context, viewport }).promise;
      const image = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob((blob) => {
          if (blob) resolve(blob);
          else reject(new Error(`PDF page ${pageNumber} could not be prepared.`));
        }, "image/png");
      });
      images.push(image);
      canvas.width = 0;
      canvas.height = 0;
      options.onPage?.(pageNumber, totalToRender);
    }
  } finally {
    await pdf.cleanup?.();
  }

  return images;
}

/**
 * Extract the text of every page (up to maxPages) without rendering images.
 * Used to auto-classify imported brochure pages into the proposal sequence.
 */
export async function extractPdfPageTexts(file: File, maxPages = 60): Promise<string[]> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  const documentTask = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  const pdf = await documentTask.promise;
  const texts: string[] = [];
  try {
    const total = Math.min(pdf.numPages, maxPages);
    for (let pageNumber = 1; pageNumber <= total; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      const content = await page.getTextContent();
      texts.push(
        content.items
          .map((item) => ("str" in item && typeof item.str === "string" ? item.str : ""))
          .join(" ")
          .replace(/\s+/g, " ")
          .trim(),
      );
    }
  } finally {
    await pdf.cleanup?.();
  }
  return texts;
}

export async function extractPdfContent(
  file: File,
  options: { maxTextPages?: number; maxImagePages?: number; scale?: number } = {},
): Promise<{ pageCount: number; text: string; imageDataUrls: string[] }> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  const documentTask = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  const pdf = await documentTask.promise;

  const textPages = Math.min(pdf.numPages, options.maxTextPages ?? 12);
  const imagePages = Math.min(pdf.numPages, options.maxImagePages ?? 3);
  const scale = options.scale ?? 1.25;
  const chunks: string[] = [];
  const imageDataUrls: string[] = [];

  try {
    for (let pageNumber = 1; pageNumber <= textPages; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      const textContent = await page.getTextContent();
      const line = textContent.items
        .map((item) => ("str" in item && typeof item.str === "string" ? item.str : ""))
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();
      if (line) {
        chunks.push(`[Page ${pageNumber}]\n${line}`);
      }

      if (pageNumber <= imagePages && typeof document !== "undefined") {
        const viewport = page.getViewport({ scale });
        const canvas = document.createElement("canvas");
        const context = canvas.getContext("2d");
        if (context) {
          canvas.width = Math.ceil(viewport.width);
          canvas.height = Math.ceil(viewport.height);
          await page.render({ canvas, canvasContext: context, viewport }).promise;
          imageDataUrls.push(canvas.toDataURL("image/jpeg", 0.82));
          canvas.width = 0;
          canvas.height = 0;
        }
      }
    }
  } finally {
    await pdf.cleanup?.();
  }

  return {
    pageCount: pdf.numPages,
    text: chunks.join("\n\n"),
    imageDataUrls,
  };
}

/**
 * The images embedded in a PDF, per page.
 *
 * A page is a composite: the master plan on the self-sufficiency page is an image
 * inside the page, not the page itself, so lifting it means reading the image
 * objects rather than re-rendering. Each result carries the page it was found on
 * and its position there, which is the provenance every lifted asset keeps.
 *
 * This is best effort by design: a PDF whose images live somewhere pdf.js cannot
 * decode simply yields none for that page, and the caller decides what to say. It
 * never invents an image.
 */
export type PdfEmbeddedImage = {
  pageIndex: number;
  index: number;
  width: number;
  height: number;
  blob: Blob;
};

export async function extractPdfEmbeddedImages(file: File): Promise<PdfEmbeddedImage[]> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const found: PdfEmbeddedImage[] = [];
  const ops = (pdfjs as unknown as { OPS?: Record<string, number> }).OPS ?? {};

  try {
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      const operatorList = await page.getOperatorList();
      const wanted = new Set(
        [ops["paintImageXObject"], ops["paintJpegXObject"], ops["paintImageMaskXObject"]].filter(
          (value): value is number => typeof value === "number",
        ),
      );
      const names: string[] = [];
      operatorList.fnArray.forEach((fn, position) => {
        if (!wanted.has(fn)) return;
        const name = (operatorList.argsArray[position] as unknown[] | undefined)?.[0];
        if (typeof name === "string" && !names.includes(name)) names.push(name);
      });

      for (const name of names) {
        const raw = page.objs.get(name) as
          | { width?: number; height?: number; data?: Uint8ClampedArray | Uint8Array }
          | null
          | undefined;
        if (!raw || typeof raw.width !== "number" || typeof raw.height !== "number" || !raw.data) {
          continue;
        }
        const blob = await imageDataToBlob(raw.width, raw.height, raw.data);
        if (!blob) continue;
        found.push({
          pageIndex: pageNumber,
          index: found.filter((item) => item.pageIndex === pageNumber).length + 1,
          width: raw.width,
          height: raw.height,
          blob,
        });
      }
    }
  } finally {
    await pdf.cleanup?.();
  }

  return found;
}

async function imageDataToBlob(
  width: number,
  height: number,
  data: Uint8ClampedArray | Uint8Array,
): Promise<Blob | null> {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) return null;
  const pixels = new Uint8ClampedArray(data.length);
  pixels.set(data);
  context.putImageData(new ImageData(pixels, width, height), 0, 0);
  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob((value) => resolve(value), "image/png");
  });
  canvas.width = 0;
  canvas.height = 0;
  return blob;
}
