import type { SourcePlugin } from "@forge/source-contract";
export const plugin: SourcePlugin = {
  id: "sberb2b", version: "0.1.0", label: "SberB2B",
  adapter: { kind: "prepared", reason: "Transport and field mapping have not been validated on real responses" },
};
