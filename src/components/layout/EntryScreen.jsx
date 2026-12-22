import React from "react";
import { ChevronRight, GalleryHorizontal, Wand2 } from "lucide-react";
import { BrandMark } from "./TopBar";

// The two modes, as the top bar's mode switch names and links them.
const CHOICES = [
  { key: "slicer", label: "切圖", href: "#/", icon: GalleryHorizontal, hint: "排成 IG 輪播，切成每一張" },
  { key: "retouch", label: "修圖", href: "#/retouch", icon: Wand2, hint: "美顏、調色、裁切、加文字" },
];

// What opening the app shows first: pick 切圖 or 修圖. Links, so a reload or
// a shared link to either mode skips this screen.
export default function EntryScreen() {
  return (
    <main className="entry">
      <div className="entry__inner">
        <header className="entry__head">
          <BrandMark size={40} />
          <p className="entry__brand">scrl</p>
          <h1 className="entry__title">今天想做什麼？</h1>
        </header>
        <nav className="entry__choices" aria-label="選擇模式">
          {CHOICES.map(({ key, label, href, icon: Icon, hint }) => (
            <a key={key} className="entry-choice" href={href}>
              <span className="start-card__mark entry-choice__mark" aria-hidden="true">
                <Icon size={26} strokeWidth={1.6} />
              </span>
              <span className="entry-choice__text">
                <span className="entry-choice__label">{label}</span>
                <span className="entry-choice__hint">{hint}</span>
              </span>
              <ChevronRight className="entry-choice__go" size={20} strokeWidth={1.8} aria-hidden="true" />
            </a>
          ))}
        </nav>
        <p className="entry__note">照片只留在你的裝置，不會上傳。</p>
      </div>
    </main>
  );
}
