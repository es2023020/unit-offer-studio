/**
 * Prints a payment schedule as a markdown table, straight from the engine.
 *
 * Usage: node --experimental-strip-types scripts/schedule-table.mts plan.json
 * The JSON holds the plan and unit exactly as the offer snapshot does, so the table
 * below is what the document will print - not a second implementation of it.
 */
import { readFileSync } from "node:fs";

import { buildPaymentSchedule } from "../src/lib/offer-engine.ts";

const file = process.argv[2];
if (!file) {
  console.error("Pass a JSON file with { unit, plan }.");
  process.exit(2);
}
const input = JSON.parse(readFileSync(file, "utf8")) as {
  unit: Parameters<typeof buildPaymentSchedule>[0];
  plan: Parameters<typeof buildPaymentSchedule>[1];
};

const calculation = buildPaymentSchedule(input.unit, input.plan);
const money = (value: number) =>
  value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

console.log(`| # | Date | Label | Share | Amount | Running total |`);
console.log(`| --- | --- | --- | --- | --- | --- |`);
let running = 0;
for (const row of calculation.installments) {
  running += row.amount;
  console.log(
    `| ${row.number} | ${row.date} | ${row.label}${row.deliveryMilestone ? " (handover)" : ""} | ${row.percentage.toFixed(2)}% | ${money(row.amount)} | ${money(running)} |`,
  );
}
console.log(
  `\nPlan price ${money(calculation.planPrice)} · rows ${calculation.installments.length} · sum ${money(running)} · maintenance ${money(calculation.maintenanceAmount)}`,
);
