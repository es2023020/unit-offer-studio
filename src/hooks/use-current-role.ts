import { useEffect, useState } from "react";

import { supabase } from "@/integrations/supabase/client";

export type AppRole = "admin" | "agent";

export function useCurrentRole(): AppRole | null {
  const [role, setRole] = useState<AppRole | null>(null);

  useEffect(() => {
    let active = true;
    void supabase.from("user_roles").select("role").maybeSingle().then(({ data }) => {
      if (active && data?.role) setRole(data.role);
    });
    return () => {
      active = false;
    };
  }, []);

  return role;
}