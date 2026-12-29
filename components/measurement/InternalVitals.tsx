"use client";

import { useRef, useEffect, useCallback } from "react";
import { useReportWebVitals } from "next/web-vitals";
import { trackInternal } from "@/lib/measurement/internal/client";
import { publicPath } from "@/lib/measurement/internal/contract";

export function InternalVitals() {
  const initialPath = useRef<string | undefined>(undefined);
  useEffect(() => { initialPath.current = location.pathname; }, []);
  const report = useCallback((metric: Parameters<Parameters<typeof useReportWebVitals>[0]>[0]) => {
    // These metrics belong to the initial document, not the subsequent SPA route.
    if (initialPath.current !== location.pathname || !publicPath(initialPath.current)) return;
    if (metric.name === "LCP" || metric.name === "INP" || metric.name === "CLS") {
      trackInternal("web_vital", `vital:${metric.name}:${metric.id}`, metric.name, metric.value);
    }
  }, []);
  useReportWebVitals(report);
  return null;
}
