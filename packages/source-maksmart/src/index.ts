import type { SourcePlugin } from "@forge/source-contract";
export const plugin: SourcePlugin = {
  id: "maksmart", version: "0.1.0", label: "Максмарт",
  adapter: { kind: "prepared", reason: "Transport and field mapping have not been validated on real responses" },
};
