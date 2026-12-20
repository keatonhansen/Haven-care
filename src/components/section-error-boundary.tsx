import { Component, type ReactNode } from "react";
import { Button } from "@/components/ui/button.tsx";

const isChunkError = (e: unknown) =>
  /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|ChunkLoadError/i.test(
    String((e as Error)?.message ?? e),
  );

/** Keeps one broken section from blanking the whole resident record. */
export default class SectionErrorBoundary extends Component<{ children: ReactNode; resetKey?: string }, { error: unknown }> {
  state = { error: null as unknown };
  static getDerivedStateFromError(error: unknown) {
    return { error };
  }
  componentDidUpdate(prev: { resetKey?: string }) {
    if (prev.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null });
  }
  render() {
    if (!this.state.error) return this.props.children;
    const stale = isChunkError(this.state.error);
    return (
      <div className="rounded-lg border p-6 text-center space-y-3">
        <p className="font-medium">{stale ? "Haven was updated. Reload to open this section." : "This section couldn't load."}</p>
        <Button onClick={() => (stale ? window.location.reload() : this.setState({ error: null }))}>
          {stale ? "Reload" : "Try again"}
        </Button>
      </div>
    );
  }
}
