export type CsvDocument = {
  headers: string[];
  rows: string[][];
};

function detectDelimiter(source: string): string {
  const firstLineEnd = source.search(/\r?\n/);
  const headerLine = firstLineEnd >= 0 ? source.slice(0, firstLineEnd) : source;
  let quoted = false;
  const counts = { ",": 0, ";": 0, "\t": 0 };

  for (let i = 0; i < headerLine.length; i += 1) {
    const ch = headerLine[i];
    if (ch === '"') {
      quoted = !quoted;
    } else if (!quoted && (ch === "," || ch === ";" || ch === "\t")) {
      counts[ch] += 1;
    }
  }

  if (counts[";"] > counts[","] && counts[";"] >= counts["\t"]) return ";";
  if (counts["\t"] > counts[","] && counts["\t"] > counts[";"]) return "\t";
  return ",";
}

export function parseCsv(text: string): CsvDocument {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const source = text.replace(/^\uFEFF/, "");
  const delimiter = detectDelimiter(source);

  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];
    if (character === '"') {
      if (quoted && source[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else {
        quoted = !quoted;
      }
    } else if (character === delimiter && !quoted) {
      row.push(cell.trim());
      cell = "";
    } else if ((character === "\n" || character === "\r") && !quoted) {
      if (character === "\r" && source[index + 1] === "\n") index += 1;
      row.push(cell.trim());
      if (row.some((value) => value.length > 0)) rows.push(row);
      row = [];
      cell = "";
    } else if (character !== undefined) {
      cell += character;
    }
  }

  row.push(cell.trim());
  if (row.some((value) => value.length > 0)) rows.push(row);
  const headers = rows.shift()?.map((header) => header.trim()) ?? [];
  return { headers, rows: rows.map((cells) => headers.map((_, index) => cells[index] ?? "")) };
}

function formatSpreadsheetCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? "" : value.toISOString().slice(0, 10);
  }
  return String(value).trim();
}

export function objectsToCsvDocument(records: Array<Record<string, unknown>>): CsvDocument {
  const headerSet = new Set<string>();
  for (const record of records) {
    for (const key of Object.keys(record)) {
      if (key.trim()) headerSet.add(key.trim());
    }
  }
  const headers = [...headerSet];
  const rows = records.map((record) =>
    headers.map((header) => formatSpreadsheetCell(record[header])),
  );
  return { headers, rows };
}

async function readFileAsText(file: File): Promise<string> {
  if (typeof file.text === "function") {
    return file.text();
  }
  if (typeof FileReader !== "undefined") {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result ?? ""));
      reader.onerror = () => reject(new Error("Could not read spreadsheet file."));
      reader.readAsText(file);
    });
  }
  return new Response(file).text();
}

export type WorkbookSheet = { name: string; rows: string[][] };

/**
 * Every sheet in a workbook, as raw cell text.
 *
 * Real developer sheets are often one sheet per project, or one sheet per
 * phase, with a different set of columns on each. Reading only the first sheet
 * silently imports a fraction of the file, so the whole workbook is returned and
 * the caller decides how to combine it.
 */
export async function parseSpreadsheetWorkbook(file: File): Promise<WorkbookSheet[]> {
  const lowerName = file.name.toLowerCase();
  if (lowerName.endsWith(".xlsx") || file.type.includes("spreadsheetml")) {
    // Our own reader, not the library: workbooks written by a streaming exporter
    // leave the entry sizes in a data descriptor, which the library's unzip
    // refuses even though the file is valid.
    const { readXlsxSheets } = await import("@/lib/xlsx");
    try {
      const buffer = await file.arrayBuffer();
      const sheets = await readXlsxSheets(buffer);
      const mapped = sheets
        .map((sheet) => ({
          name: sheet.name,
          rows: sheet.rows.map((row) => row.map((cell) => (cell ?? "").trim())),
        }))
        .filter((sheet) => sheet.rows.some((row) => row.some((cell) => cell)));
      if (mapped.length) return mapped;
    } catch (cause) {
      // Fall through to the library reader: a workbook this reader cannot open is
      // still worth trying the other way round rather than telling the user the
      // file has no data.
      console.warn("Own xlsx reader failed, trying the library reader", cause);
    }
    const parsed = await parseSpreadsheetFile(file);
    return [{ name: file.name, rows: [parsed.headers, ...parsed.rows] }];
  }
  const parsed = await parseSpreadsheetFile(file);
  return [{ name: file.name, rows: [parsed.headers, ...parsed.rows] }];
}

export async function parseSpreadsheetFile(file: File): Promise<CsvDocument> {
  const lowerName = file.name.toLowerCase();
  if (lowerName.endsWith(".xlsx") || file.type.includes("spreadsheetml")) {
    const { readSheet } = await import("read-excel-file/browser");
    const sheetRows = await readSheet(file);
    const normalized = sheetRows
      .map((cells) => cells.map((cell) => formatSpreadsheetCell(cell)))
      .filter((cells) => cells.some((cell) => cell.length > 0));
    const headers = normalized.shift() ?? [];
    return {
      headers,
      rows: normalized.map((cells) => headers.map((_, index) => cells[index] ?? "")),
    };
  }
  if (lowerName.endsWith(".json") || file.type === "application/json") {
    const parsed = JSON.parse(await readFileAsText(file)) as unknown;
    const list = Array.isArray(parsed)
      ? parsed
      : typeof parsed === "object" &&
          parsed !== null &&
          "units" in parsed &&
          Array.isArray((parsed as { units: unknown }).units)
        ? (parsed as { units: unknown[] }).units
        : [];
    const records = list.filter(
      (item): item is Record<string, unknown> => typeof item === "object" && item !== null,
    );
    return objectsToCsvDocument(records);
  }
  return parseCsv(await readFileAsText(file));
}
