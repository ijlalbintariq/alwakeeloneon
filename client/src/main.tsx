import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";

// Judgment HTML stays readable until its reader takes over with the same record.
try {
  const seoPrerender = document.getElementById("seo-prerender");
  if (seoPrerender && !document.getElementById("public-judgment-data")) {
    seoPrerender.remove();
  }
} catch (e) {
  console.error("Failed to remove SEO pre-render block:", e);
}

createRoot(document.getElementById("root")!).render(<App />);
