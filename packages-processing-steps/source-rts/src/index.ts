import type { SourcePlugin } from "@forge/source-contract";
export const plugin: SourcePlugin = {
  id: "rts",
  version: "0.1.0",
  label: "РТС / РТС-Маркет",
  adapter: {
    kind: "prepared",
    reason:
      "Площадка закрыта Anti-DDoS защитой (HTTP 503); часть процедур РТС поступает через агрегатор B2B-Center, прямой доступ требует официального API",
  },
};
