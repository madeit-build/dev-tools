import { Component, type ReactNode } from "react";

// The last line of defence. Everything is validated on the way in, so this
// should never show; if it does, it says so and offers the way back, which a
// blank page does not.
export class ErrorBoundary extends Component<
  { children: ReactNode },
  { failed: string | null }
> {
  state = { failed: null as string | null };

  static getDerivedStateFromError(error: unknown): { failed: string } {
    return { failed: error instanceof Error ? error.message : String(error) };
  }

  render(): ReactNode {
    if (this.state.failed === null) return this.props.children;
    return (
      <main className="empty">
        <h1 className="wordmark">orrery</h1>
        <h2>This view could not be drawn.</h2>
        <p>{this.state.failed}</p>
        <p>
          <a href="#/" onClick={() => this.setState({ failed: null })}>
            Back to the fleet.
          </a>
        </p>
      </main>
    );
  }
}
