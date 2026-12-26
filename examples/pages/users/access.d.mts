import type { ScreenIr, createCompiledRuntime } from "@screen-spec/core/runtime";
export interface User {
  id: string;
  name: string;
  email: string;
  role: string;
  status: string;
}
export function editSession(
  runtime: typeof createCompiledRuntime,
  ir: ScreenIr,
  user: User,
  actor: string,
): {
  changeActor(next: string): void;
  snapshot(): { data: Record<string, unknown>; state: string; messages: string[] };
  read(id: string): unknown;
  send(id: string, input?: { value: string }): false | { id: string; args: unknown[] }[];
  reply(
    id: string,
    result:
      | { kind: "success"; result: { data: User } }
      | { kind: "failure"; code?: string }
      | { kind: "unknown" },
  ): boolean;
};
