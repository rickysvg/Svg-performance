"use client";

import { Component, type ReactNode } from "react";

/**
 * Keeps one broken card from taking down the whole page. The rest of the page
 * stays usable and this spot shows a short note with a retry.
 */
export class SoftBoundary extends Component<
  { children: ReactNode; label?: string },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.error("SoftBoundary", this.props.label ?? "", error);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="status" data-soft-boundary={this.props.label ?? ""} className="rounded-xl border border-line bg-card px-3 py-3 text-sm">
        <p>{this.props.label ? `${this.props.label} did not load.` : "This part did not load."} The rest of the page is fine.</p>
        <button
          type="button"
          onClick={() => this.setState({ failed: false })}
          className="touch-target mt-2 rounded-full border border-line px-4 text-sm"
        >
          Try again
        </button>
      </div>
    );
  }
}
