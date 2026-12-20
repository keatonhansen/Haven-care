import { useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Button } from "@/components/ui/button.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Building2, CheckCircle2, PenLine, RotateCcw } from "lucide-react";
import { format } from "date-fns";
import { toast } from "sonner";
import { cn } from "@/lib/utils.ts";

export default function SignPage() {
  const { token } = useParams<{ token: string }>();
  const request = useQuery(api.signRequests.getByToken, { token: token ?? "" });
  const submitSignature = useMutation(api.signRequests.submitSignature);
  const generateUploadUrl = useMutation(api.signRequests.generateUploadUrl);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [isDrawing, setIsDrawing] = useState(false);
  const [hasDrawn, setHasDrawn] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const lastPos = useRef<{ x: number; y: number } | null>(null);

  // Set up canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = "#1a1a2e";
    ctx.lineWidth = 2.5;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
  }, [request]);

  const getPos = (e: React.MouseEvent | React.TouchEvent, canvas: HTMLCanvasElement) => {
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    if ("touches" in e) {
      const touch = e.touches[0];
      return {
        x: (touch.clientX - rect.left) * scaleX,
        y: (touch.clientY - rect.top) * scaleY,
      };
    }
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const startDraw = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const canvas = canvasRef.current;
    if (!canvas) return;
    setIsDrawing(true);
    setHasDrawn(true);
    lastPos.current = getPos(e, canvas);
  };

  const draw = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    if (!isDrawing || !canvasRef.current || !lastPos.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const pos = getPos(e, canvas);
    ctx.beginPath();
    ctx.moveTo(lastPos.current.x, lastPos.current.y);
    ctx.lineTo(pos.x, pos.y);
    ctx.stroke();
    lastPos.current = pos;
  };

  const stopDraw = () => {
    setIsDrawing(false);
    lastPos.current = null;
  };

  const clearCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    setHasDrawn(false);
  };

  const handleSubmit = async () => {
    if (!hasDrawn || !token) {
      toast.error("Please draw your signature first");
      return;
    }
    const canvas = canvasRef.current;
    if (!canvas) return;

    setSubmitting(true);
    try {
      // Convert canvas to blob
      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob((b) => {
          if (b) resolve(b);
          else reject(new Error("Failed to export signature"));
        }, "image/png");
      });

      // Upload to Convex storage — token validates the request server-side
      const uploadUrl = await generateUploadUrl({ token: token ?? "" });
      const res = await fetch(uploadUrl, {
        method: "POST",
        headers: { "Content-Type": "image/png" },
        body: blob,
      });
      const { storageId } = await res.json() as { storageId: Id<"_storage"> };

      await submitSignature({ token, signatureStorageId: storageId });
      setSubmitted(true);
      toast.success("Document signed successfully!");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to submit signature";
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  if (request === undefined) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background p-6">
        <div className="w-full max-w-lg space-y-4">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-48 w-full" />
          <Skeleton className="h-10 w-full" />
        </div>
      </div>
    );
  }

  if (request === null) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background p-6">
        <div className="text-center space-y-3">
          <Building2 className="w-12 h-12 mx-auto text-muted-foreground/40" />
          <h2 className="text-xl font-bold">Signing Link Not Found</h2>
          <p className="text-muted-foreground">This link may have expired or is invalid.</p>
        </div>
      </div>
    );
  }

  if (request.status === "signed" || submitted) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background p-6">
        <div className="text-center space-y-4 max-w-sm">
          <div className="w-16 h-16 rounded-full bg-green-100 flex items-center justify-center mx-auto">
            <CheckCircle2 className="w-8 h-8 text-green-700" />
          </div>
          <h2 className="text-2xl font-bold">Document Signed</h2>
          <p className="text-muted-foreground">
            <strong>{request.docLabel}</strong> for <strong>{request.residentName}</strong> has been
            signed{request.signedAt ? ` on ${format(new Date(request.signedAt), "MMMM d, yyyy 'at' h:mm a")}` : ""}.
          </p>
          <p className="text-sm text-muted-foreground">
            Thank you, {request.recipientName}. You may close this window.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      {/* Header */}
      <div className="bg-sidebar border-b px-6 py-4">
        <div className="flex items-center gap-2.5 max-w-2xl mx-auto">
          <div className="w-8 h-8 rounded-lg bg-sidebar-primary flex items-center justify-center">
            <Building2 className="w-4 h-4 text-sidebar-primary-foreground" />
          </div>
          <div>
            <p className="text-sidebar-foreground font-semibold text-sm">The Abbington</p>
            <p className="text-sidebar-foreground/50 text-xs">Electronic Signature</p>
          </div>
        </div>
      </div>

      <div className="max-w-2xl mx-auto px-6 py-8 space-y-6">
        {/* Document details */}
        <div className="bg-card border rounded-xl p-6 space-y-4">
          <div>
            <p className="text-sm text-muted-foreground">Hello, {request.recipientName}</p>
            <h1 className="text-xl font-bold mt-1">Please Sign: {request.docLabel}</h1>
            <p className="text-muted-foreground text-sm mt-1">
              Regarding <strong>{request.residentName}</strong>
            </p>
          </div>

          <div className="text-sm text-muted-foreground border-t pt-4">
            <p>
              By signing below, you confirm that you have reviewed and agree to the{" "}
              <strong>{request.docLabel}</strong> on behalf of {request.residentName}.
            </p>
          </div>
        </div>

        {/* Signature canvas */}
        <div className="bg-card border rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <PenLine className="w-4 h-4 text-muted-foreground" />
              <p className="font-medium text-sm">Draw Your Signature</p>
            </div>
            <Button variant="ghost" size="sm" onClick={clearCanvas} className="h-7 text-xs">
              <RotateCcw className="w-3 h-3 mr-1.5" />
              Clear
            </Button>
          </div>

          <div className={cn("rounded-lg border-2 overflow-hidden", hasDrawn ? "border-primary/40" : "border-dashed border-muted-foreground/30")}>
            <canvas
              ref={canvasRef}
              width={600}
              height={200}
              className="w-full cursor-crosshair touch-none bg-white"
              onMouseDown={startDraw}
              onMouseMove={draw}
              onMouseUp={stopDraw}
              onMouseLeave={stopDraw}
              onTouchStart={startDraw}
              onTouchMove={draw}
              onTouchEnd={stopDraw}
            />
          </div>

          {!hasDrawn && (
            <p className="text-xs text-muted-foreground text-center">
              Use your mouse or touchscreen to draw your signature above
            </p>
          )}
        </div>

        {/* Date */}
        <div className="flex items-center justify-between text-sm text-muted-foreground px-1">
          <span>Date: {format(new Date(), "MMMM d, yyyy")}</span>
          <span>Recipient: {request.recipientName}</span>
        </div>

        {/* Submit */}
        <Button
          className="w-full"
          size="lg"
          onClick={handleSubmit}
          disabled={!hasDrawn || submitting}
        >
          {submitting ? "Submitting..." : "Sign Document"}
        </Button>

        <p className="text-xs text-center text-muted-foreground">
          By clicking "Sign Document" you are electronically signing this document. This signature is legally binding.
        </p>
      </div>
    </div>
  );
}
