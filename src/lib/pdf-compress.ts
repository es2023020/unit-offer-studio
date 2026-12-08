/**
 * A compressed copy of a brochure, built from the pages the browser already
 * rendered.
 *
 * Used only when the file is over the ceiling: the pages exist as images by then,
 * so a PDF of those images at JPEG quality is a readable reference copy that fits
 * under the limit. It is not the original and the screen says so.
 */
export async function compressRenderedPages(pages: Blob[]): Promise<Blob> {
  const { jsPDF } = await import("jspdf");
  if (!pages.length) throw new Error("There are no rendered pages to compress.");

  const first = await blobToImage(pages[0]!);
  const width = first.width;
  const height = first.height;
  const doc = new jsPDF({
    unit: "px",
    format: [width, height],
    orientation: width >= height ? "landscape" : "portrait",
    compress: true,
  });

  for (let index = 0; index < pages.length; index += 1) {
    if (index > 0) doc.addPage([width, height], width >= height ? "landscape" : "portrait");
    const image = await blobToImage(pages[index]!);
    doc.addImage(await blobToDataUrl(pages[index]!), "PNG", 0, 0, width, height, undefined, "FAST");
    image.width = 0;
  }
  return doc.output("blob");
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("A rendered page could not be read back."));
    reader.readAsDataURL(blob);
  });
}

function blobToImage(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("A rendered page could not be measured."));
    };
    image.src = url;
  });
}
