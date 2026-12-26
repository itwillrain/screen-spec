// Per loaded screen, never serialized to browser storage or navigation state.
export function slot<T>() {
  let current: T | undefined;
  return {
    read: () => current,
    write: (value: T | undefined) => {
      current = value;
    },
  };
}
export type Slot<T> = ReturnType<typeof slot<T>>;
