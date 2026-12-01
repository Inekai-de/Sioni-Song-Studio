import { openUrl } from "@tauri-apps/plugin-opener";
import type { InstalledBuild } from "../../types";
import { useI18n } from "../i18n";
import type { useSettingsDraft } from "./useSettingsDraft";

export function AboutSettings({onError}: {
  state: ReturnType<typeof useSettingsDraft>;
  build: InstalledBuild;
  onError: (error: unknown) => void;
}) {
  const {t}=useI18n();
  return <section className="settings-section">
    <h4>Sioni Song Studio · 0.1.12</h4>
    <p className="small">© 2026 Chris Dimperl</p>
    <button type="button" className="sek settings-link-button" onClick={()=>void openUrl("https://github.com/rabbitfiremediacreation/music-generator-desktop").catch(onError)}>{t("github")} · Music Generator Desktop <span aria-hidden="true">↗</span></button>
  </section>;
}
