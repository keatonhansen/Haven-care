import { Component } from "react";
import type { ReactNode } from "react";
import { errorCode, errorMessage } from "./errors";

type Props = { children: ReactNode; onCode?: (code: string) => void; resetKey?: unknown };
type State = { error: unknown };

/** Shows a refused query's message in place of the screen instead of a blank page. */
export class Guard extends Component<Props, State> {
  state: State = { error: null };
  static getDerivedStateFromError(error: unknown) { return { error }; }
  componentDidCatch(error: unknown) { const c = errorCode(error); if (c) this.props.onCode?.(c); }
  componentDidUpdate(prev: Props) { if (prev.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null }); }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="card notice" role="alert">
        <p>{errorMessage(this.state.error)}</p>
        <button className="btn" onClick={() => this.setState({ error: null })}>Try again</button>
      </div>
    );
  }
}
