import { expect, it } from "vitest";
import { decodeText, parseLog } from "@/lib/parse-log";

it("attlog.dat من ZKTeco", () => {
  const file = parseLog("        1\t2026-12-01 07:58:11\t1\t0\t1\t0\r\n       12\t2026-12-01 16:03:00\t1\t1\t1\t0\r\n");
  expect(file).toEqual({ rows: [{ pin: "1", at: "2026-12-01T07:58:11", name: undefined }, { pin: "12", at: "2026-12-01T16:03:00", name: undefined }], skipped: 0, ambiguous: false });
});
it("CSV الذي تحفظه الأداة", () => {
  const file = parseLog('\ufeff"رقم الموظف","الاسم","التاريخ","الوقت"\r\n"104","منى، عبدالله","2026-10-26","07:52:00"');
  expect(file.rows).toEqual([{ pin: "104", name: "منى، عبدالله", at: "2026-10-26T07:52:00" }]);
});
it("ترتيب اليوم والشهر", () => {
  const text = "No,Name,DateTime\n5,Ali,03/04/2026 08:05 PM";
  expect(parseLog(text, "dmy")).toMatchObject({ ambiguous: true, rows: [{ pin: "5", at: "2026-04-03T20:05:00" }] });
  expect(parseLog(text, "mdy").rows[0].at).toBe("2026-03-04T20:05:00");
  expect(parseLog("5,25/04/2026 08:05").ambiguous).toBe(false);
});
it("يتخطى السطور الفاسدة ويعدّها", () => expect(parseLog("1\t2026-02-31 08:00:00\n2\tx\n3\t2026-02-01 08:00:00")).toMatchObject({ skipped: 2, rows: [{ pin: "3" }] }));
it("ملف قديم بترميز ويندوز العربي", () => expect(decodeText(new Uint8Array([0xe3, 0xe4, 0xec]).buffer)).toBe("منى"));
