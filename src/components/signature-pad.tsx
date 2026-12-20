import { useRef, type RefObject } from "react";
import { Eraser } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";

type Props = {
  canvasRef: RefObject<HTMLCanvasElement | null>;
  onDrawnChange: (drawn: boolean) => void;
};

/** Finger, stylus or mouse signature box. Read it with canvasRef.current.toBlob(). */
export default function SignaturePad({ canvasRef, onDrawnChange }: Props) {
  const last = useRef<{ x: number; y: number } | null>(null);

  const point = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const c = e.currentTarget;
    const r = c.getBoundingClientRect();
    return { x: ((e.clientX - r.left) * c.width) / r.width, y: ((e.clientY - r.top) * c.height) / r.height };
  };

  const down = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    last.current = point(e);
  };

  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const ctx = e.currentTarget.getContext("2d");
    if (!last.current || !ctx) return;
    const p = point(e);
    ctx.strokeStyle = "#111827";
    ctx.lineWidth = 3;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(last.current.x, last.current.y);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    last.current = p;
    onDrawnChange(true);
  };

  const clear = () => {
    const c = canvasRef.current;
    c?.getContext("2d")?.clearRect(0, 0, c.width, c.height);
    onDrawnChange(false);
  };

  return (
    <div className="space-y-1.5">
      {/* Always white so the ink reads the same in dark mode and on paper */}
      <canvas
        ref={canvasRef}
        width={600}
        height={180}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={() => (last.current = null)}
        onPointerLeave={() => (last.current = null)}
        className="w-full h-32 rounded-lg border-2 border-dashed bg-white touch-none cursor-crosshair"
        aria-label="Signature box"
      />
      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span>Sign above with a finger or mouse</span>
        <Button type="button" variant="ghost" size="sm" onClick={clear} className="h-7 cursor-pointer">
          <Eraser className="w-3.5 h-3.5" />Clear
        </Button>
      </div>
    </div>
  );
}
