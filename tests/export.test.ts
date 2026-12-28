import ExcelJS from "exceljs";
import { expect, it } from "vitest";
import type { Report } from "@shared/reports/model";
import { toDocx } from "@shared/reports/docx";
import { toXlsx } from "@shared/reports/xlsx";

const report: Report = {
  title: "تجربة", company: "شركة", from: "2026-12-01", to: "2026-12-02",
  columns: [{ label: "التاريخ", kind: "date", width: 11 }, { label: "الدخول", kind: "clock", width: 9 }, { label: "الساعات", kind: "duration", width: 9 }],
  sections: [{ rows: [["2026-12-01", 480, { value: 1500, tone: "bad" }]], totals: ["الإجمالي", null, 1500] }],
};

it("ملف Excel فيه تواريخ وأوقات حقيقية تقبل الجمع", async () => {
  const book = new ExcelJS.Workbook();
  await book.xlsx.load((await toXlsx(report)) as unknown as ArrayBuffer);
  const sheet = book.worksheets[0];
  expect(sheet.views[0].rightToLeft).toBe(true);
  expect(sheet.getCell("A4").value).toEqual(new Date("2026-12-01T00:00:00Z"));
  expect(sheet.getCell("C4").numFmt).toBe("[hh]:mm");
  expect(sheet.getCell("A5").value).toBe("الإجمالي");
  expect(sheet.getCell("A5").numFmt).toBeUndefined();
});
it("ملف Word", async () => expect((await toDocx(report)).subarray(0, 2).toString()).toBe("PK"));
