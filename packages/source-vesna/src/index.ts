import type { SourcePlugin } from "@forge/source-contract";
export const plugin: SourcePlugin = {
  id: "vesna", version: "0.1.0", label: "VESNA.Маркет",
  adapter: { kind: "prepared", reason: "Transport and field mapping have not been validated on real responses" },
};
