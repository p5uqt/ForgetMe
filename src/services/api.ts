import { invoke } from "@tauri-apps/api/core";
export const api = <T>(op: string, payload: object = {}): Promise<T> =>
  invoke<T>("request", { op, payload });
