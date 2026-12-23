// M7 用の入力例。expected は評価器に渡さない。
export const editCases = [
  { input: { actor: "admin", fields: { role: "admin" } }, expected: { branch: "editable", to: "editing" } },
  { input: { actor: "admin", fields: { role: "editor" } }, expected: { branch: "editable", to: "editing" } },
  { input: { actor: "admin", fields: { role: "viewer" } }, expected: { branch: "readOnly", to: "viewing" } },
  { input: { actor: "viewer", fields: { role: "admin" } }, expected: { reason: "denied" } },
  { input: { actor: "admin", fields: {} }, expected: { reason: "inconclusive" } },
] as const;

export const weeklyCases = [
  { input: { inPeriod: true, previewReady: true }, expected: { edit: "allowed", apply: "allowed" } },
  { input: { inPeriod: true, previewReady: false }, expected: { edit: "allowed", apply: "denied" } },
  { input: { inPeriod: false, previewReady: true }, expected: { edit: "denied", apply: "allowed" } },
  { input: { inPeriod: false, previewReady: false }, expected: { edit: "denied", apply: "denied" } },
  { input: { previewReady: true }, expected: { edit: "inconclusive", apply: "allowed" } },
] as const;
