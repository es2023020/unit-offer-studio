/**
 * Reading a real .xlsx.
 *
 * The bug this file guards against is invisible in a hand-written fixture with
 * every cell filled: real developer sheets leave cells empty, and Excel writes
 * those as self-closing tags. A reader that treats "<c r="G2" s="3"/>" as the
 * start of a paired cell swallows the cells after it, and every value shifts one
 * column left, which is how a price arrived in the area column of a live import.
 */
import { describe, expect, it } from "vitest";
import { readXlsxSheets } from "@/lib/xlsx";

/** A zip with stored entries: enough for the reader, and no dependencies. */
function zip(files: Record<string, string>): Uint8Array {
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;

  for (const [name, content] of Object.entries(files)) {
    const nameBytes = encoder.encode(name);
    const data = encoder.encode(content);
    const local = new Uint8Array(30 + nameBytes.length + data.length);
    const localView = new DataView(local.buffer);
    localView.setUint32(0, 0x04034b50, true);
    localView.setUint16(8, 0, true); // stored
    localView.setUint32(18, data.length, true);
    localView.setUint32(22, data.length, true);
    localView.setUint16(26, nameBytes.length, true);
    local.set(nameBytes, 30);
    local.set(data, 30 + nameBytes.length);

    const entry = new Uint8Array(46 + nameBytes.length);
    const entryView = new DataView(entry.buffer);
    entryView.setUint32(0, 0x02014b50, true);
    entryView.setUint16(10, 0, true); // stored
    entryView.setUint32(20, data.length, true);
    entryView.setUint32(24, data.length, true);
    entryView.setUint16(28, nameBytes.length, true);
    entryView.setUint32(42, offset, true);
    entry.set(nameBytes, 46);

    chunks.push(local);
    central.push(entry);
    offset += local.length;
  }

  const centralSize = central.reduce((total, entry) => total + entry.length, 0);
  const end = new Uint8Array(22);
  const endView = new DataView(end.buffer);
  endView.setUint32(0, 0x06054b50, true);
  endView.setUint16(8, central.length, true);
  endView.setUint16(10, central.length, true);
  endView.setUint32(12, centralSize, true);
  endView.setUint32(16, offset, true);

  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0) + centralSize + end.length;
  const out = new Uint8Array(total);
  let cursor = 0;
  for (const chunk of [...chunks, ...central, end]) {
    out.set(chunk, cursor);
    cursor += chunk.length;
  }
  return out;
}

function workbook(sheetXml: string, shared: string[] = []): Uint8Array {
  return zip({
    "xl/workbook.xml":
      '<workbook><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>',
    "xl/_rels/workbook.xml.rels":
      '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
    "xl/sharedStrings.xml":
      shared.length > 0
        ? `<sst>${shared.map((value) => `<si><t>${value}</t></si>`).join("")}</sst>`
        : "<sst></sst>",
    "xl/worksheets/sheet1.xml": sheetXml,
  });
}

describe("reading a sheet with empty cells", () => {
  it("keeps every value in its own column when a cell is empty", async () => {
    // Row 1: Area | Roof | Price, row 2: 180 | (empty) | 20350687.5
    const xml =
      '<worksheet><sheetData>' +
      '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c></row>' +
      '<row r="2"><c r="A2"><v>180</v></c><c r="B2" s="3"/><c r="C2"><v>20350687.5</v></c></row>' +
      "</sheetData></worksheet>";

    const [sheet] = await readXlsxSheets(workbook(xml, ["BUA (SQM)", "Roof Area", "Unit Total Price"]));
    expect(sheet?.rows[0]).toEqual(["BUA (SQM)", "Roof Area", "Unit Total Price"]);
    // The price stays in the third column instead of sliding into the second.
    expect(sheet?.rows[1]).toEqual(["180", "", "20350687.5"]);
  });

  it("keeps a trailing empty cell from swallowing the next row", async () => {
    const xml =
      '<worksheet><sheetData>' +
      '<row r="1"><c r="A1"><v>1</v></c><c r="B1" s="1"/><c r="C1"/></row>' +
      '<row r="2"><c r="A2"><v>2</v></c></row>' +
      "</sheetData></worksheet>";
    const [sheet] = await readXlsxSheets(workbook(xml));
    expect(sheet?.rows).toEqual([["1", "", ""], ["2"]]);
  });
});
