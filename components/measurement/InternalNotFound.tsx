"use client";

import { useEffect } from "react";
import { trackInternalNotFound } from "@/lib/measurement/internal/client";

export function InternalNotFound() {
  useEffect(() => { trackInternalNotFound(); }, []);
  return null;
}
