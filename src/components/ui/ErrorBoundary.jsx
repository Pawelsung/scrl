import React from "react";
import { clearDraft, readDraftForBackup } from "../../lib/draftStore.js";
import { downloadBlob } from "../../lib/exportImage.js";

// Catches a render failure anywhere in the editor. Without it a draft that
// crashes the editor would crash it again on every reload, with no way out.
export default class ErrorBoundary extends React.Component {
  state = { failed: false, confirmingClear: false, message: "" };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error, info) {
    console.error("Editor crashed:", error, info?.componentStack);
  }

  downloadBackup = async () => {
    try {
      const snapshot = await readDraftForBackup();
      if (!snapshot) {
        this.setState({ message: "這個瀏覽器裡沒有草稿可以下載。" });
        return;
      }
      downloadBlob(new Blob([JSON.stringify(snapshot)], { type: "application/json" }), "scrl-project.json");
      this.setState({ message: "已下載草稿備份 scrl-project.json，之後可以從「檔案」開啟。" });
    } catch (error) {
      console.error("Draft backup failed:", error);
      this.setState({ message: "草稿讀不出來，無法下載備份。" });
    }
  };

  clearAndReload = async () => {
    if (!this.state.confirmingClear) {
      this.setState({ confirmingClear: true, message: "" });
      return;
    }
    try {
      await clearDraft();
      window.location.reload();
    } catch (error) {
      console.error("Draft clear failed:", error);
      this.setState({ confirmingClear: false, message: "草稿清除失敗，請到瀏覽器設定清除這個網站的資料。" });
    }
  };

  render() {
    if (!this.state.failed) return this.props.children;
    const { confirmingClear, message } = this.state;

    return (
      <main className="error-screen">
        <div className="error-screen__card" role="alert">
          <h1>編輯器無法顯示</h1>
          <p>重新載入通常就能恢復。如果重新載入後還是這個畫面，請先下載草稿備份，再清除草稿重新開始。</p>
          {message && <p role="status">{message}</p>}
          <div className="error-screen__actions">
            <button type="button" className="btn btn--primary" onClick={() => window.location.reload()}>
              重新載入
            </button>
            <button type="button" className="btn" onClick={this.downloadBackup}>
              下載草稿備份
            </button>
            <button type="button" className="btn btn--danger" onClick={this.clearAndReload}>
              {confirmingClear ? "確定清除？照片和草稿無法復原" : "清除草稿並重新開始"}
            </button>
          </div>
        </div>
      </main>
    );
  }
}
