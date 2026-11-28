import React from "react";
import { reportCrash } from "@/lib/crash-report";

type Props = { children: React.ReactNode; name?: string; fallback?: React.ReactNode; resetKey?: string | number | boolean | null };
type State = { failed: boolean; key: Props["resetKey"] };

/** حائط أمان صغير حوالين مكوّن واحد (شيت المشاركة، المشغّل...): لو اتكسر، بنخفيه ونبعت البلاغ، والشاشة نفسها تفضل شغالة. */
export class SoftBoundary extends React.Component<Props, State> {
  state: State = { failed: false, key: this.props.resetKey };
  static getDerivedStateFromError(): Partial<State> {
    return { failed: true };
  }
  static getDerivedStateFromProps(p: Props, s: State): Partial<State> | null {
    if (p.resetKey !== s.key) return { failed: false, key: p.resetKey };
    return null;
  }
  componentDidCatch(error: Error, info: React.ErrorInfo) {
    void reportCrash({
      phase: "render-error",
      message: `[soft:${this.props.name ?? "?"}] ${error?.message ?? "render error"}`,
      stack: `${error?.stack ?? ""}\n--- component stack ---\n${info?.componentStack ?? ""}`,
    });
  }
  render() {
    return this.state.failed ? (this.props.fallback ?? null) : this.props.children;
  }
}
