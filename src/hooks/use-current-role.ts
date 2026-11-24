import { useEffect, useState } from "react";

import { getCurrentUser, subscribeWorkspace, type AppRole } from "@/lib/workspace-store";

export type { AppRole };

export function useCurrentRole(): AppRole | null {
  const [role, setRole] = useState<AppRole | null>(() => getCurrentUser()?.role ?? null);

  useEffect(() => {
    setRole(getCurrentUser()?.role ?? null);
    return subscribeWorkspace(() => {
      setRole(getCurrentUser()?.role ?? null);
    });
  }, []);

  return role;
}
