import type { SourcePlugin } from "@forge/source-contract";
export const plugin: SourcePlugin = {
  id: "uptrade", version: "0.1.0", label: "Uptrade",
  adapter: { kind: "prepared", reason: "Transport and field mapping have not been validated on real responses" },
};
