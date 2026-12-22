import React, { Component, Suspense, lazy, useEffect, useState } from "react";
import App from "./App";
import EntryScreen from "./components/layout/EntryScreen";

// The retouch tab is downloaded the first time it is opened, so the slicer
// starts exactly as fast as it did before the tab existed.
const RetouchApp = lazy(() => import("./retouch/RetouchApp.jsx"));

const RETOUCH_HASH = "#/retouch";
// Opening the app's address (no #) shows the entry screen; #/ is 切圖 and
// #/retouch is 修圖, so a reload or a shared link stays in its mode.
const modeOfHash = () => {
  const hash = window.location.hash.split("?")[0];
  if (hash === "" || hash === "#") return "entry";
  return hash === RETOUCH_HASH ? "retouch" : "slicer";
};

// Out of sight but still laid out: the slicer keeps its undo history, selection
// and zoom, and its canvas keeps its size, so coming back shows it untouched.
const PARKED_STYLE = { position: "fixed", inset: 0, visibility: "hidden", pointerEvents: "none" };

// A failed download of the retouch tab (offline, or a deploy replaced the
// file) must not take the slicer down with it.
class RetouchBoundary extends Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="empty-state" role="alert">
        <span>修圖沒有載入成功，請檢查網路後再試一次。</span>
        <button type="button" className="btn btn--small" onClick={() => window.location.reload()}>重新載入</button>
        <a className="btn btn--small" href="#/">回切圖</a>
      </div>
    );
  }
}

export default function Root() {
  const [mode, setMode] = useState(modeOfHash);
  const isRetouch = mode === "retouch";
  // The slicer stays mounted behind the entry screen too, so its work is read
  // in while the person chooses.
  const parked = mode !== "slicer";

  useEffect(() => {
    const onHashChange = () => setMode(modeOfHash());
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  return (
    <>
      <div style={parked ? PARKED_STYLE : { height: "100%" }} inert={parked ? "" : undefined} aria-hidden={parked || undefined}>
        <App active={!parked} />
      </div>
      {mode === "entry" && <EntryScreen />}
      {isRetouch && (
        <RetouchBoundary>
          <Suspense fallback={<p className="empty-state" role="status">正在開啟修圖…</p>}>
            <RetouchApp />
          </Suspense>
        </RetouchBoundary>
      )}
    </>
  );
}
