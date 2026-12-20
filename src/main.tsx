import { createRoot } from "react-dom/client";
import App from "./App.tsx";

// After a new publish, an open tab can ask for old code files that no longer exist. Reload once instead of hanging.
window.addEventListener("vite:preloadError", () => {
  if (sessionStorage.getItem("haven-reloaded")) return;
  sessionStorage.setItem("haven-reloaded", "1");
  window.location.reload();
});
window.addEventListener("load", () => setTimeout(() => sessionStorage.removeItem("haven-reloaded"), 10000));

createRoot(document.getElementById("root")!).render(<App />);
