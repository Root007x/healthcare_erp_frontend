"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useAuth } from "@/auth/AuthProvider";
import { homeFor } from "@/components/shell/nav";
import { LoadingBlock } from "@/components/ui";

export function HomeRedirect() {
  const router = useRouter();
  const { canAll, canAny, doctorId } = useAuth();
  useEffect(() => {
    router.replace(homeFor(canAll, canAny, !!doctorId));
  }, [router, canAll, canAny, doctorId]);
  return <LoadingBlock />;
}
