import { Link } from "framework7-react";
import { openSettings } from "../lib/ui";

// Pulsante rotondo in alto a destra, come l'avatar delle schermate di riferimento
export default function ProfileButton() {
  return (
    <Link
      className="glass-btn"
      aria-label="Impostazioni"
      iconIos="f7:person_crop_circle"
      iconMd="material:account_circle"
      onClick={openSettings}
    />
  );
}
