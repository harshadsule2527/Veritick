import React from "react";
import { Button } from "./Button";
import { EmptyState } from "./Feedback";

/** Keeps one broken page from blanking the whole console. Reset it by changing `resetKey`. */
export class ErrorBoundary extends React.Component<{ resetKey?: string; children: React.ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error("[TradeVisor] page crashed", error, info.componentStack);
  }

  componentDidUpdate(prev: { resetKey?: string }) {
    if (prev.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null });
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="rounded-lg border border-line bg-surface">
        <EmptyState
          title="This page hit an error"
          action={
            <div className="flex gap-2">
              <Button onClick={() => this.setState({ error: null })}>Try again</Button>
              <Button variant="primary" onClick={() => window.location.reload()}>
                Reload
              </Button>
            </div>
          }
        >
          {this.state.error.message || "Something went wrong while drawing this page."} The server and your orders are not affected.
        </EmptyState>
      </div>
    );
  }
}
