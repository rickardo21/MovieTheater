import { useState } from "react";
import { Popup, View, Page, Navbar, NavRight, Link, List, ListInput, Block, BlockTitle, Button } from "framework7-react";
import { defaultApiBase, getApiBase, setApiBase } from "../lib/api";
import { closeSettings, useSettingsOpen } from "../lib/ui";

// Finestra modale con le impostazioni: per ora l'indirizzo del server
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
    <Popup opened={opened} onPopupClosed={closeSettings}>
      <View>
        <Page>
          <Navbar title="Impostazioni">
            <NavRight>
              <Link popupClose text="Fine" />
            </NavRight>
          </Navbar>

          <BlockTitle>Server</BlockTitle>
          <List strong inset dividersIos>
            <ListInput
              label="Indirizzo"
              type="url"
              placeholder={defaultApiBase || "Questo dispositivo"}
              value={server}
              clearButton
              onInput={(e: { target: { value: string } }) => setServer(e.target.value)}
            />
          </List>
          <Block className="server-actions">
            <Button round tonal text="Salva" onClick={save} />
            <Button round text="Ripristina" onClick={reset} />
          </Block>
          <Block className="footnote">
            Nella versione che gira sul telefono l'indirizzo resta vuoto: l'app usa il server locale.
          </Block>
        </Page>
      </View>
    </Popup>
  );
}
