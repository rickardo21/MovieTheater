# MovieTheater sul telefono (iSH)

Tutto gira sull'iPhone: nessun server esterno. Il server è un solo file Python (`server.py`) che serve anche l'app.

## Installazione (una volta sola)

1. Installa **iSH** dall'App Store (gratuita) e aprila.
2. Nel terminale di iSH:

   ```sh
   apk add python3 git ca-certificates
   git clone --depth 1 -b local-bundle https://github.com/rickardo21/movietheater.git movietheater
   cd movietheater
   cp .env.example .env
   ```

   Se il repository è privato, il clone chiede un accesso: usa un token GitHub di sola lettura al posto della password.
3. Metti il tuo token TMDB nel file `.env`: `vi .env` (premi `i`, scrivi dopo `TMDB_API_TOKEN=`, poi `Esc` e `:wq`).
4. Controlla che Python sia installato: `python3 --version`.

## Uso

```sh
cd movietheater && sh start.sh
```

Poi apri **Safari** e vai su `http://localhost:4000`. Per averla come app: Condividi → **Aggiungi a Home**.

## Tenere il server acceso

iOS ferma le app in background. Prima di avviare il server puoi provare a lanciare, nella stessa sessione di iSH:

```sh
cat /dev/location > /dev/null &
```

(iSH chiede il permesso di localizzazione: serve a tenerla attiva.) Se iSH viene chiusa, il server si ferma e l'app sulla Home non si apre finché non lo riavvii con `sh start.sh`.

## Aggiornare

```sh
cd movietheater && sh update.sh
```

Il file `.env` non viene toccato.

## Cosa funziona

Catalogo, ricerca, dettagli, stagioni ed episodi, riproduzione con ripresa del punto, "Continua a guardare" e "La mia lista". Questi dati restano sul telefono (non si sincronizzano con il sito o la TV).

## Problemi

- `ATTENZIONE: manca TMDB_API_TOKEN`: il file `.env` è vuoto o nella cartella sbagliata.
- `HTTP 403 getting content src`: la sorgente dei film rifiuta la richiesta. È un blocco della sorgente, non dell'app.
- Pagina bianca o "non riesco a connettermi": il server non è in esecuzione, riavvialo con `sh start.sh`.
