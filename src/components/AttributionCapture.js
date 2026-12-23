"use client";

import { useEffect } from "react";
import { captureRedditClickId } from "@/lib/analytics";

export default function AttributionCapture() {
  useEffect(() => {
    captureRedditClickId();
  }, []);
  return null;
}
