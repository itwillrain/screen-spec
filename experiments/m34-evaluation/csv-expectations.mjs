// Fixed business expectations. Count alone cannot identify the chosen candidate.
export const pending = {
  state: "reading",
  error: null,
  candidate: null,
  count: null,
  replace: false,
  visible: false,
  allowed: false,
};
export const initial = {
  state: "preview",
  error: null,
  candidate: "prior",
  count: 2,
  replace: true,
  visible: true,
  allowed: true,
};
export const latest = { ...initial, candidate: "B", replace: false };

export const reselected = { ...latest, replace: true };

export function outgoing({ candidate, replace }) {
  return { candidate, replace };
}
