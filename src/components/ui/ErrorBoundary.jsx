import React from "react";
import { strToU8, zipSync } from "fflate";
import { clearAllProjects, readProjectsForBackup } from "../../lib/projectStore.js";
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
      const backups = await readProjectsForBackup();
      if (!backups.length) {
        this.setState({ message: "這個瀏覽器裡沒有作品可以下載。" });
        return;
      }
      if (backups.length === 1) {
        downloadBlob(new Blob([JSON.stringify(backups[0].snapshot)], { type: "application/json" }), "scrl-project.json");
        this.setState({ message: "已下載作品檔 scrl-project.json，之後可以從「我的作品」開啟。" });
        return;
      }
      // One file per project, numbered so two projects with the same name cannot collide.
      const files = {};
      backups.forEach((backup, index) => {
        files[`scrl-project-${String(index + 1).padStart(2, "0")}.json`] = strToU8(JSON.stringify(backup.snapshot));
      });
      downloadBlob(new Blob([zipSync(files, { level: 0 })], { type: "application/zip" }), "scrl-projects.zip");
      this.setState({ message: `已下載 ${backups.length} 個作品的作品檔 scrl-projects.zip，解壓縮後可以從「我的作品」逐一開啟。` });
    } catch (error) {
      console.error("Draft backup failed:", error);
      this.setState({ message: "作品讀不出來，無法下載作品檔。" });
    }
  };

  clearAndReload = async () => {
    if (!this.state.confirmingClear) {
      this.setState({ confirmingClear: true, message: "" });
      return;
    }
    try {
      await clearAllProjects();
      window.location.reload();
    } catch (error) {
      console.error("Draft clear failed:", error);
      this.setState({ confirmingClear: false, message: "刪除失敗，請到瀏覽器設定清除這個網站的資料。" });
    }
  };

  render() {
    if (!this.state.failed) return this.props.children;
    const { confirmingClear, message } = this.state;

    return (
      <main className="error-screen">
        <div className="error-screen__card" role="alert">
          <h1>編輯器無法顯示</h1>
          <p>重新載入通常就能恢復。如果重新載入後還是這個畫面，請先下載作品檔，再刪除全部作品重新開始。</p>
          {message && <p role="status">{message}</p>}
          <div className="error-screen__actions">
            <button type="button" className="btn btn--primary" onClick={() => window.location.reload()}>
              重新載入
            </button>
            <button type="button" className="btn" onClick={this.downloadBackup}>
              下載作品檔
            </button>
            <button type="button" className="btn btn--danger" onClick={this.clearAndReload}>
              {confirmingClear ? "確定刪除？所有作品和照片無法復原" : "刪除全部作品並重新開始"}
            </button>
          </div>
        </div>
      </main>
    );
  }
}
