"use client";

import { useSession } from "@/hooks/useSession";
import { canCall } from "@/lib/permissions";

export function useCan(operation: string): boolean {
  const { permissions } = useSession();
  return canCall(permissions, operation);
}
