export default [
  {
    id: "csv",
    states: ["preview", "reading", "failed", "applied"],
    events: [
      {
        kind: "input",
        id: "readAgain",
        from: "preview",
        to: "reading",
        set: { count: 0, candidate: null },
        request: "parseCsv",
      },
      { kind: "outcome", id: "success", from: "reading", to: "preview", copy: "count" },
      { kind: "outcome", id: "fail", from: "reading", to: "failed" },
      { kind: "input", id: "apply", from: "preview", to: "applied", when: "count != 0" },
    ],
  },
  {
    id: "weekly",
    states: ["editing", "applied"],
    events: [
      { kind: "input", id: "editCell", from: "editing", to: "editing", when: "inPeriod == true" },
      { kind: "input", id: "applyPlan", from: "editing", to: "applied", when: "previewReady == true" },
    ],
  },
  {
    id: "user",
    states: ["editing", "submitting", "error"],
    events: [
      { kind: "input", id: "submit", from: "editing", to: "submitting", request: "updateUser" },
      { kind: "outcome", id: "validationError", from: "submitting", to: "editing" },
      { kind: "outcome", id: "failure", from: "submitting", to: "error" },
    ],
  },
] satisfies import("./notation.js").Model;
