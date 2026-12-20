import { useEffect, useState } from "react";

// Scales a fixed-size print layout down to fit its preview container.
export function useFitScale(baseWidth: number) {
  const [node, setNode] = useState<HTMLDivElement | null>(null);
  const [scale, setScale] = useState(0.5);

  useEffect(() => {
    if (!node) return;
    const observer = new ResizeObserver(([entry]) => {
      setScale(Math.min(1, entry.contentRect.width / baseWidth));
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [node, baseWidth]);

  return { ref: setNode, scale };
}
