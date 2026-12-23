import { useEffect, useState } from "react";
import { api } from "../services/api";
import { useApp, notify } from "../stores/app";
export function useQuery<T>(op: string, data: object = {}, delay = 0) {
  const rev = useApp((s) => s.rev),
    key = JSON.stringify(data);
  const [result, put] = useState<{ key: string; data: T }>();
  useEffect(() => {
    let alive = true;
    const timer = setTimeout(() => {
      api<T>(op, JSON.parse(key))
        .then((data) => {
          if (alive) put({ key, data });
        })
        .catch((e) => {
          if (alive) notify(e);
        });
    }, delay);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [key, op, rev, delay]);
  return result?.key === key ? result.data : undefined;
}
