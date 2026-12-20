import { useCallback, useEffect, useRef, useState } from "react";

export type CameraError = "unsupported" | "denied" | "not_found" | "busy" | "failed";

export const CAMERA_ERROR_TEXT: Record<CameraError, string> = {
  unsupported: "This browser can't open the camera. Use \"Phone camera\" or upload a file instead.",
  denied: "Camera access is blocked. Allow the camera for this site in your browser settings, then try again.",
  not_found: "No camera was found on this device.",
  busy: "The camera is being used by another app. Close it and try again.",
  failed: "Couldn't start the camera. Try again, or use \"Phone camera\" instead.",
};

function errorKind(err: unknown): CameraError {
  const name = err instanceof Error ? err.name : "";
  if (name === "NotAllowedError" || name === "PermissionDeniedError" || name === "SecurityError") return "denied";
  if (name === "NotFoundError" || name === "DevicesNotFoundError" || name === "OverconstrainedError") return "not_found";
  if (name === "NotReadableError" || name === "TrackStartError") return "busy";
  return "failed";
}

/** Live back-camera feed for document capture. Stops the camera on unmount. */
export function useCamera() {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [active, setActive] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<CameraError | null>(null);

  const isSupported = typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia;

  const stop = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setActive(false);
  }, []);

  const start = useCallback(async () => {
    if (!isSupported) {
      setError("unsupported");
      return;
    }
    setStarting(true);
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment", width: { ideal: 1920 }, height: { ideal: 1440 } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) videoRef.current.srcObject = stream;
      setActive(true);
    } catch (err) {
      setError(errorKind(err));
    } finally {
      setStarting(false);
    }
  }, [isSupported]);

  /** Grabs the current frame as a JPEG blob. */
  const capture = useCallback(async (): Promise<Blob | null> => {
    const video = videoRef.current;
    if (!video || !streamRef.current || !video.videoWidth) return null;
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0);
    return new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.92));
  }, []);

  // Release the camera when the component goes away
  useEffect(() => stop, [stop]);

  return { videoRef, active, starting, error, isSupported, start, stop, capture };
}
