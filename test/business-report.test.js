import test from "node:test";
import assert from "node:assert/strict";
import { strFromU8, unzipSync } from "fflate";
import { calculateIncomeStatement, createExcelWorkbook } from "../src/routes/admin.js";

test("income statement subtracts linked purchase costs and expenses", () => {
  assert.deepEqual(calculateIncomeStatement(250000, 90000, 15000), {
    revenue: 250000,
    costOfGoods: 90000,
    grossProfit: 160000,
    expenses: 15000,
    companyFeeIncome: 0,
    netIncome: 145000,
  });
});

test("approved commissioner fees increase net income without changing sales gross profit", () => {
  assert.deepEqual(calculateIncomeStatement(250000, 90000, 15000, 5000), {
    revenue: 250000,
    costOfGoods: 90000,
    grossProfit: 160000,
    expenses: 15000,
    companyFeeIncome: 5000,
    netIncome: 150000,
  });
});

test("Excel export is a valid workbook with the required report sheets", () => {
  const workbook = createExcelWorkbook([
    { name: "Income Statement", rows: [["Net income", 145000]] },
    { name: "Transactions", rows: [["From", "To"]] },
    { name: "Expenses", rows: [["Description", "Amount"]] },
  ]);
  const files = unzipSync(workbook);

  assert.ok(files["[Content_Types].xml"]);
  const workbookXml = strFromU8(files["xl/workbook.xml"]);
  assert.match(workbookXml, /Income Statement/);
  assert.match(workbookXml, /Transactions/);
  assert.match(workbookXml, /Expenses/);
  assert.match(strFromU8(files["xl/worksheets/sheet1.xml"]), /<v>145000<\/v>/);
});

test("Excel export safely encodes user-entered text and strips invalid XML controls", () => {
  const workbook = createExcelWorkbook([
    { name: "Transactions", rows: [["A & B <item>", "left\u0001right"]] },
  ]);
  const sheet = strFromU8(unzipSync(workbook)["xl/worksheets/sheet1.xml"]);

  assert.match(sheet, /A &amp; B &lt;item&gt;/);
  assert.match(sheet, /leftright/);
  assert.doesNotMatch(sheet, /\u0001/);
});
