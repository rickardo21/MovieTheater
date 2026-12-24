import { useState } from "react";
import Modal from "./Modal";
import { defaultApiBase, getApiBase, setApiBase } from "../lib/api";
import { closeSettings, useSettingsOpen } from "../lib/ui";

// Impostazioni: per ora l'indirizzo del server
export default function SettingsPopup() {
  const opened = useSettingsOpen();
  const [server, setServer] = useState(getApiBase());

  const save = () => {
    setApiBase(server);
    window.location.reload();
  };

  const reset = () => {
    setApiBase("");
    window.location.reload();
  };

  return (
    <Modal open={opened} title="Impostazioni" closeLabel="Fine" onClose={closeSettings}>
      <div className="settings">
        <label className="settings-label" htmlFor="server-url">
          Server
        </label>
        <input
          id="server-url"
          className="settings-input"
          type="url"
          inputMode="url"
          autoCapitalize="none"
          autoCorrect="off"
          placeholder={defaultApiBase || "Questo dispositivo"}
          value={server}
          onChange={(e) => setServer(e.target.value)}
        />
        <div className="settings-actions">
          <button type="button" className="pill pill-primary" onClick={save}>
            Salva
          </button>
          <button type="button" className="pill" onClick={reset}>
            Ripristina
          </button>
        </div>
        <p className="footnote">Nella versione che gira sul telefono l'indirizzo resta vuoto: l'app usa il server locale.</p>
      </div>
    </Modal>
  );
}
