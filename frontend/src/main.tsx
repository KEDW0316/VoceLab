import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { api } from "./lib/api";
import { I18nProvider } from "./lib/i18n";
import "./index.css";

// 프론트엔드 미처리 예외·Promise 거부도 ~/.vocelab/logs/vocelab.log 에 기록
window.addEventListener("error", (e) => {
  const detail = e.error?.stack || e.message || String(e);
  api.log_error(`Uncaught Error: ${detail}`).catch(() => {});
});
window.addEventListener("unhandledrejection", (e) => {
  const detail = e.reason?.stack || String(e.reason);
  api.log_error(`Unhandled Rejection: ${detail}`).catch(() => {});
});

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <I18nProvider>
      <App />
    </I18nProvider>
  </React.StrictMode>
);
