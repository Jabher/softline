import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { loadDataset } from "../packages-datasets/data/dist/index.js";
import { qualify } from "../packages-processing-steps/step-qualification/dist/index.js";
import { generateReport } from "../packages-processing-steps/reports/dist/index.js";

// Curated public snapshot, deliberately independent from mail and live model calls.
const root = resolve(import.meta.dirname, "..");
const dataset = await loadDataset(
  resolve(root, "packages-datasets/real-public/2026-11-26.json"),
);
const createdAt = "2026-11-26T13:17:02Z";
const rows = dataset.procurements.map((procurement) => ({
  procurement,
  eligibility: qualify(procurement, new Date(createdAt)),
  offer: null,
}));
const output = resolve(root, "outputs/real-public/marketplace.xlsx");
await mkdir(resolve(root, "outputs/real-public"), { recursive: true });
await writeFile(
  output,
  await generateReport({
    id: "public-examples-2026-11-26",
    createdAt,
    schema: dataset.schema,
    rows,
    coverage: dataset.coverage,
    changes: [],
  }),
);
console.log(
  JSON.stringify({
    output,
    rows: rows.length,
    knownPrices: rows.filter((row) => row.procurement.amountKopecks !== null)
      .length,
  }),
);
