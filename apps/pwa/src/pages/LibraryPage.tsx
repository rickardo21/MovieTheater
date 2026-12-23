import { useState } from "react";
import { Page, Navbar, NavRight, Block, BlockTitle, List, ListItem, SwipeoutActions, SwipeoutButton } from "framework7-react";
import PlayerPopup, { type PlayTarget } from "../components/PlayerPopup";
import ProfileButton from "../components/ProfileButton";
import { img } from "../lib/api";
import { removeProgress, useLibrary, type Progress } from "../lib/store";

const label = (p: Progress) =>
  p.type === "tv" && p.season !== undefined && p.episode !== undefined ? `Stagione ${p.season} · Episodio ${p.episode}` : "Film";

const minutesLeft = (p: Progress) => Math.max(1, Math.round((p.duration - p.position) / 60));

export default function LibraryPage() {
  const library = useLibrary();
  const [playing, setPlaying] = useState<PlayTarget | null>(null);

  const resume = (p: Progress) =>
    setPlaying({
      type: p.type,
      id: p.id,
      title: p.title,
      poster: p.poster,
      backdrop: p.backdrop,
      season: p.season,
      episode: p.episode,
      label: label(p),
    });

  const recent = [...library.progress].sort((a, b) => b.updatedAt - a.updatedAt);
  const isEmpty = recent.length === 0 && library.list.length === 0;

  return (
    <Page name="library">
      <Navbar large title="Libreria">
        <NavRight>
          <ProfileButton />
        </NavRight>
      </Navbar>

      {isEmpty && (
        <Block className="empty-state empty-library">
          <h3>La tua libreria è vuota</h3>
          <p>I film e le serie che aggiungi con + e quelli che inizi a guardare compariranno qui.</p>
        </Block>
      )}

      {recent.length > 0 && (
        <>
          <BlockTitle medium>Continua a guardare</BlockTitle>
          <List mediaList strong inset dividersIos>
            {recent.map((p) => {
              const thumb = img(p.backdrop ?? p.poster, "w342");
              const pct = Math.min(100, Math.round((p.position / p.duration) * 100));
              return (
                <ListItem
                  key={`${p.type}-${p.id}`}
                  swipeout
                  link="#"
                  title={p.title}
                  subtitle={label(p)}
                  text={`${minutesLeft(p)} min rimasti`}
                  onClick={() => resume(p)}
                >
                  {thumb && (
                    <span slot="media" className="resume-thumb">
                      <img src={thumb} alt="" width="112" height="63" loading="lazy" />
                      <span className="resume-bar" style={{ width: `${pct}%` }} />
                    </span>
                  )}
                  <SwipeoutActions right>
                    <SwipeoutButton color="red" onClick={() => removeProgress(p.type, p.id)}>
                      Rimuovi
                    </SwipeoutButton>
                  </SwipeoutActions>
                </ListItem>
              );
            })}
          </List>
        </>
      )}

      {library.list.length > 0 && (
        <>
          <BlockTitle medium>La mia lista</BlockTitle>
          <List mediaList strong inset dividersIos>
            {library.list.map((t) => {
              const poster = img(t.poster, "w185");
              return (
                <ListItem
                  key={`${t.type}-${t.id}`}
                  link={`/detail/${t.type}/${t.id}/`}
                  title={t.title}
                  subtitle={t.type === "movie" ? "Film" : "Serie"}
                >
                  {poster && <img slot="media" src={poster} alt="" width="54" height="81" className="thumb" loading="lazy" />}
                </ListItem>
              );
            })}
          </List>
        </>
      )}

      <PlayerPopup target={playing} onClose={() => setPlaying(null)} />
    </Page>
  );
}
