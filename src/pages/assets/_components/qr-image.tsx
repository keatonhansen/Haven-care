import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { cn } from "@/lib/utils.ts";


/** A QR code drawn as an image. Black on white so it scans in either color scheme. */
export default function QrImage({ value, size = 160, className }: { value: string; size?: number; className?: string }) {
  const [src, setSrc] = useState<string | null>(null);
  // QR generation is async and runs outside React, so it lives in an effect
  useEffect(() => {
    let live = true;
    QRCode.toDataURL(value, { margin: 1, width: size * 2, errorCorrectionLevel: "M" })
      .then((url) => { if (live) setSrc(url); })
      .catch(() => { if (live) setSrc(null); });
    return () => { live = false; };
  }, [value, size]);
  return src
    ? <img src={src} alt="QR code" width={size} height={size} className={cn("bg-white", className)} />
    : <div style={{ width: size, height: size }} className={cn("bg-muted animate-pulse", className)} />;
}
