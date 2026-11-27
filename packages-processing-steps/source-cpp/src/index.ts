import type { SourcePlugin } from "@forge/source-contract";
export const plugin: SourcePlugin = {
  id: "cpp", version: "0.1.0", label: "ЦПП",
  adapter: { kind: "prepared", reason: "Transport and field mapping have not been validated on real responses" },
};
