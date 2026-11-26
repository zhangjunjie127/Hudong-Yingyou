import { createRoot } from "react-dom/client";
import DouyinWebPreview from "./douyin-web-preview.js";
import { applyAppearance, readAppearance } from "./appearance.js";
import { t } from "./i18n.js";
import "./styles.css";

applyAppearance(readAppearance());
document.title = t("storyPreview.title");
createRoot(document.getElementById("root")!).render(<DouyinWebPreview />);
