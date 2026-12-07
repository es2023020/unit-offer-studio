/**
 * A small .xlsx reader that does not depend on how the file was zipped.
 *
 * The common library reads the sizes from each entry's local header. Server
 * generated workbooks (bank exports, developer portals, anything produced by a
 * streaming writer) leave those sizes at zero and put them in a data descriptor
 * after the compressed bytes, so the reader fails on a perfectly valid file. The
 * sizes are always in the central directory, so this reads from there and
 * inflates each entry itself.
 */

export type XlsxSheet = { name: string; rows: string[][] };

type ZipEntry = {
  name: string;
  method: number;
  compressedSize: number;
  localOffset: number;
};

function readUint32(view: DataView, offset: number): number {
  return view.getUint32(offset, true);
}

function readUint16(view: DataView, offset: number): number {
  return view.getUint16(offset, true);
}

function findEndOfCentralDirectory(view: DataView): number {
  const minimum = Math.max(0, view.byteLength - 65_557);
  for (let offset = view.byteLength - 22; offset >= minimum; offset -= 1) {
    if (readUint32(view, offset) === 0x06054b50) return offset;
  }
  throw new Error("This file is not a valid .xlsx workbook.");
}

function readCentralDirectory(bytes: Uint8Array): ZipEntry[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const eocd = findEndOfCentralDirectory(view);
  const count = readUint16(view, eocd + 10);
  let offset = readUint32(view, eocd + 16);
  const entries: ZipEntry[] = [];
  const decoder = new TextDecoder();

  for (let index = 0; index < count; index += 1) {
    if (readUint32(view, offset) !== 0x02014b50) break;
    const method = readUint16(view, offset + 10);
    const compressedSize = readUint32(view, offset + 20);
    const nameLength = readUint16(view, offset + 28);
    const extraLength = readUint16(view, offset + 30);
    const commentLength = readUint16(view, offset + 32);
    const localOffset = readUint32(view, offset + 42);
    const name = decoder.decode(bytes.subarray(offset + 46, offset + 46 + nameLength));
    entries.push({ name, method, compressedSize, localOffset });
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const stream = new DecompressionStream("deflate-raw");
  const writer = stream.writable.getWriter();
  // Write and read at the same time, and wait for the write to finish before
  // returning. Firing the write and closing without waiting truncates the entry
  // in some browsers, which turned a readable sheet into "no rows"; waiting for
  // the write before anything reads stalls on backpressure.
  const finished = writer
    .write(new Uint8Array(data) as unknown as BufferSource)
    .then(() => writer.close());
  const buffer = await new Response(stream.readable).arrayBuffer();
  await finished;
  return new Uint8Array(buffer);
}

async function entryBytes(bytes: Uint8Array, entry: ZipEntry): Promise<Uint8Array> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const local = entry.localOffset;
  if (readUint32(view, local) !== 0x04034b50) {
    throw new Error("This file is not a valid .xlsx workbook.");
  }
  const nameLength = readUint16(view, local + 26);
  const extraLength = readUint16(view, local + 28);
  const start = local + 30 + nameLength + extraLength;
  const data = bytes.subarray(start, start + entry.compressedSize);
  if (entry.method === 0) return data;
  if (entry.method === 8) return inflateRaw(data);
  throw new Error("This workbook uses a compression method that is not supported.");
}

function decodeText(bytes: Uint8Array): string {
  return new TextDecoder("utf-8").decode(bytes);
}

function unescapeXml(value: string): string {
  return value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCharCode(Number(code)))
    .replace(/&amp;/g, "&");
}

function sharedStringsFrom(xml: string): string[] {
  const items = xml.match(/<si\b[\s\S]*?<\/si>/g) ?? [];
  return items.map((item) => {
    const parts = item.match(/<t\b[^>]*>([\s\S]*?)<\/t>/g) ?? [];
    return unescapeXml(
      parts
        .map((part) => part.replace(/<[^>]+>/g, ""))
        .join("")
        .trim(),
    );
  });
}

function columnIndex(reference: string): number {
  const letters = reference.replace(/[^A-Z]/gi, "").toUpperCase();
  let value = 0;
  for (const letter of letters) value = value * 26 + (letter.charCodeAt(0) - 64);
  return Math.max(0, value - 1);
}

function rowsFrom(xml: string, shared: string[]): string[][] {
  const rows: string[][] = [];
  const rowMatches = xml.match(/<row\b[^>]*\/>|<row\b[\s\S]*?<\/row>/g) ?? [];
  for (const rowXml of rowMatches) {
    const cells: string[] = [];
    // The self-closing form must be tried first. With the paired form first, an
    // empty cell (<c r="G2" s="3"/>) matched from its own "<c" up to the next
    // "</c>", swallowing the cells after it: every value shifted left, so a price
    // landed in the area column and the sheet looked plausible but was wrong.
    const cellMatches = rowXml.match(/<c\b[^>]*\/>|<c\b[\s\S]*?<\/c>/g) ?? [];
    let cursor = 0;
    for (const cellXml of cellMatches) {
      const reference = /r="([A-Z]+)\d+"/i.exec(cellXml)?.[1] ?? "";
      const index = reference ? columnIndex(reference) : cursor;
      const type = /t="([^"]+)"/.exec(cellXml)?.[1] ?? "";
      let value = "";
      if (type === "s") {
        const raw = /<v>([\s\S]*?)<\/v>/.exec(cellXml)?.[1] ?? "";
        value = shared[Number(raw)] ?? "";
      } else if (type === "inlineStr") {
        value = unescapeXml(
          (/<t\b[^>]*>([\s\S]*?)<\/t>/.exec(cellXml)?.[1] ?? "").replace(/<[^>]+>/g, ""),
        );
      } else if (type === "str") {
        value = unescapeXml(/<v>([\s\S]*?)<\/v>/.exec(cellXml)?.[1] ?? "");
      } else {
        value = unescapeXml(/<v>([\s\S]*?)<\/v>/.exec(cellXml)?.[1] ?? "");
      }
      while (cells.length < index) cells.push("");
      cells[index] = value.trim();
      cursor = index + 1;
    }
    rows.push(cells);
  }
  return rows;
}

export async function readXlsxSheets(input: ArrayBuffer | Uint8Array): Promise<XlsxSheet[]> {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const entries = readCentralDirectory(bytes);
  const byName = new Map(entries.map((entry) => [entry.name, entry]));

  const read = async (name: string): Promise<string> => {
    const entry = byName.get(name);
    if (!entry) return "";
    return decodeText(await entryBytes(bytes, entry));
  };

  const workbook = await read("xl/workbook.xml");
  if (!workbook) throw new Error("This workbook has no sheets.");
  const relationships = await read("xl/_rels/workbook.xml.rels");
  const sharedEntry = byName.has("xl/sharedStrings.xml")
    ? sharedStringsFrom(await read("xl/sharedStrings.xml"))
    : [];

  const relTargets = new Map<string, string>();
  for (const match of relationships.matchAll(/<Relationship\b[^>]*>/g)) {
    const id = /Id="([^"]+)"/.exec(match[0])?.[1];
    const target = /Target="([^"]+)"/.exec(match[0])?.[1];
    if (id && target) {
      relTargets.set(id, target.startsWith("/") ? target.slice(1) : `xl/${target}`);
    }
  }

  const sheets: XlsxSheet[] = [];
  for (const match of workbook.matchAll(/<sheet\b[^>]*>/g)) {
    const name = unescapeXml(/name="([^"]*)"/.exec(match[0])?.[1] ?? "");
    const relId = /r:id="([^"]+)"/.exec(match[0])?.[1] ?? "";
    const target = relTargets.get(relId);
    if (!target) continue;
    const xml = await read(target);
    if (!xml) continue;
    sheets.push({ name, rows: rowsFrom(xml, sharedEntry) });
  }
  return sheets;
}
