"use client";

import { useEffect, useRef } from "react";
import QRCode from "qrcode";

/** Purely decorative — encodes a mock string, not a real eSewa payment QR. */
export function PaymentQr({ seed, size = 160 }: { seed: string; size?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (ref.current) void QRCode.toCanvas(ref.current, `ESEWA-SANDBOX-${seed}`, { width: size, margin: 1 });
  }, [seed, size]);

  return <canvas ref={ref} aria-hidden className="rounded-lg border" />;
}
