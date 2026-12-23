import { useEffect, useMemo, useState } from "react";
import { Page, Navbar, NavLeft, NavRight, Link, Block, Button, Preloader } from "framework7-react";
import PlayerPopup, { type PlayTarget } from "../components/PlayerPopup";
import Rail, { type RailEntry } from "../components/Rail";
import {
  apiGet,
  img,
  titleOf,
  yearOf,
  type Episode,
  type MediaType,
  type MovieDetail,
  type Paged,
  type SeasonDetail,
  type TitleItem,
  type TvDetail,
} from "../lib/api";
import { isInList, toggleInList, useLibrary } from "../lib/store";

interface Props {
  f7route: { params: Record<string, string> };
}

const OVERVIEW_PREVIEW_CHARS = 140;

export default function DetailPage({ f7route }: Props) {
  const { type, id } = f7route.params;
  const mediaType: MediaType = type === "tv" ? "tv" : "movie";
  const isTv = mediaType === "tv";
  const library = useLibrary();

  const [item, setItem] = useState<MovieDetail | TvDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [seasonNumber, setSeasonNumber] = useState(1);
  const [season, setSeason] = useState<SeasonDetail | null>(null);
  const [similar, setSimilar] = useState<RailEntry[]>([]);
  const [playing, setPlaying] = useState<PlayTarget | null>(null);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    setItem(null);
    setError(null);
    setExpanded(false);
    apiGet<MovieDetail | TvDetail>(isTv ? `/api/tmdb/tv/${id}` : `/api/tmdb/movies/${id}`)
      .then((data) => {
        setItem(data);
        if (isTv) {
          const tv = data as TvDetail;
          const first = tv.seasons.find((s) => s.season_number > 0) ?? tv.seasons[0];
          if (first) setSeasonNumber(first.season_number);
        }
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : "Errore"));

    apiGet<Paged<TitleItem>>(isTv ? `/api/tmdb/tv/${id}/recommendations` : `/api/tmdb/movies/${id}/recommendations`)
      .then((data) => setSimilar(data.results.slice(0, 12).map((it) => ({ item: it, mediaType }))))
      .catch(() => setSimilar([]));
  }, [id, isTv, mediaType]);

  useEffect(() => {
    if (!isTv) return;
    setSeason(null);
    apiGet<SeasonDetail>(`/api/tmdb/tv/${id}/seasons/${seasonNumber}`)
      .then(setSeason)
      .catch(() => setSeason(null));
  }, [id, isTv, seasonNumber]);

  const saved = useMemo(
    () =>
      item
        ? { type: mediaType, id: item.id, title: titleOf(item), poster: item.poster_path, backdrop: item.backdrop_path }
        : null,
    [item, mediaType]
  );

  const inList = item ? isInList(library, mediaType, item.id) : false;
  const art = img(item?.poster_path ?? item?.backdrop_path, "w780");
  const last = item ? library.progress.find((p) => p.type === mediaType && p.id === item.id) : undefined;

  const startEpisode = (sn: number, en: number, name?: string) => {
    if (!saved) return;
    setPlaying({
      ...saved,
      season: sn,
      episode: en,
      label: `Stagione ${sn} · Episodio ${en}${name ? ` · ${name}` : ""}`,
    });
  };

  // Il pulsante principale: riprende da dove eri, altrimenti parte dall'inizio
  const play = () => {
    if (!saved) return;
    if (!isTv) {
      setPlaying({ ...saved });
      return;
    }
    if (last && last.season !== undefined && last.episode !== undefined) {
      setSeasonNumber(last.season);
      startEpisode(last.season, last.episode);
      return;
    }
    startEpisode(seasonNumber, season?.episodes[0]?.episode_number ?? 1, season?.episodes[0]?.name);
  };

  // Episodio successivo nella stagione in riproduzione, se esiste
  const nextEpisode = useMemo<Episode | undefined>(() => {
    if (!isTv || !playing || playing.episode === undefined || !season) return undefined;
    if (season.season_number !== playing.season) return undefined;
    return season.episodes.find((e) => e.episode_number === playing.episode! + 1);
  }, [isTv, playing, season]);

  const share = async () => {
    if (!item) return;
    try {
      await navigator.share({ title: titleOf(item), text: item.overview });
    } catch {
      // l'utente ha annullato la condivisione
    }
  };

  const canShare = typeof navigator !== "undefined" && "share" in navigator;
  const tv = isTv ? (item as TvDetail | null) : null;
  const movie = !isTv ? (item as MovieDetail | null) : null;

  const genres = item?.genres?.map((g) => g.name).slice(0, 3) ?? [];
  const metaTop = item ? [isTv ? "Serie" : "Film", ...genres].join(" · ") : "";
  const metaBottom = item
    ? [
        yearOf(item),
        movie?.runtime ? `${movie.runtime} min` : "",
        tv ? `${tv.number_of_seasons} ${tv.number_of_seasons === 1 ? "stagione" : "stagioni"}` : "",
        item.vote_average ? `★ ${item.vote_average.toFixed(1)}` : "",
      ]
        .filter(Boolean)
        .join(" · ")
    : "";

  const playLabel = last ? (isTv && last.season !== undefined ? `Riprendi S${last.season} E${last.episode}` : "Riprendi") : "Riproduci";
  const overview = item?.overview ?? "";
  const longOverview = overview.length > OVERVIEW_PREVIEW_CHARS;
  const seasons = tv?.seasons.filter((s) => s.season_number > 0) ?? [];

  return (
    <Page name="detail" className="detail-page hero-page">
      <Navbar transparent>
        <NavLeft>
          <Link back className="glass-btn" aria-label="Indietro" iconIos="f7:chevron_left" iconMd="material:arrow_back" />
        </NavLeft>
        {canShare && item && (
          <NavRight>
            <Link className="glass-btn" aria-label="Condividi" iconIos="f7:square_arrow_up" iconMd="material:share" onClick={share} />
          </NavRight>
        )}
      </Navbar>

      {error && (
        <Block className="empty-state detail-error">
          <h3>Impossibile caricare il titolo</h3>
          <p>{error}</p>
        </Block>
      )}

      {!error && !item && (
        <Block className="empty-state detail-error">
          <Preloader />
        </Block>
      )}

      {item && saved && (
        <>
          <div className="detail-hero">{art && <img src={art} alt="" />}</div>

          <Block className="detail-head">
            <h1 className="detail-title">{titleOf(item)}</h1>
            <p className="detail-meta">{metaTop}</p>
            <p className="detail-meta detail-meta-small">{metaBottom}</p>
            <div className="detail-actions">
              <Button round fill large text={playLabel} iconIos="f7:play_fill" iconMd="material:play_arrow" onClick={play} />
              <Button
                round
                tonal
                large
                aria-label={inList ? "Rimuovi dalla mia lista" : "Aggiungi alla mia lista"}
                iconIos={inList ? "f7:checkmark" : "f7:plus"}
                iconMd={inList ? "material:check" : "material:add"}
                onClick={() => toggleInList(saved)}
              />
            </div>
            {overview && (
              <p className={expanded ? "detail-overview" : "detail-overview detail-overview-clamped"}>
                {overview}
                {longOverview && !expanded && (
                  <button type="button" className="more-btn" onClick={() => setExpanded(true)}>
                    ALTRO
                  </button>
                )}
              </p>
            )}
          </Block>

          {tv && seasons.length > 0 && (
            <>
              <label className="season-select">
                <span>Stagione {seasonNumber}</span>
                <svg width="12" height="16" viewBox="0 0 12 16" aria-hidden="true">
                  <path d="M2 6l4-4 4 4M2 10l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                <select value={seasonNumber} onChange={(e) => setSeasonNumber(Number(e.target.value))} aria-label="Stagione">
                  {seasons.map((s) => (
                    <option key={s.id} value={s.season_number}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>

              {!season && (
                <Block className="empty-state">
                  <Preloader />
                </Block>
              )}

              {season && (
                <div className="rail episode-rail">
                  {season.episodes.map((ep) => {
                    const still = img(ep.still_path, "w342");
                    return (
                      <Link key={ep.id} className="episode-card" onClick={() => startEpisode(seasonNumber, ep.episode_number, ep.name)}>
                        <span className="episode-art">{still && <img src={still} alt="" loading="lazy" />}</span>
                        <span className="episode-body">
                          <span className="episode-kicker">Episodio {ep.episode_number}</span>
                          <span className="episode-title">{ep.name}</span>
                          {ep.overview && <span className="episode-text">{ep.overview}</span>}
                          {ep.runtime ? <span className="episode-time">{ep.runtime} min</span> : null}
                        </span>
                      </Link>
                    );
                  })}
                </div>
              )}
            </>
          )}

          <Rail title="Ti potrebbe piacere" entries={similar} />
        </>
      )}

      <PlayerPopup
        target={playing}
        onClose={() => setPlaying(null)}
        onNext={nextEpisode ? () => startEpisode(seasonNumber, nextEpisode.episode_number, nextEpisode.name) : undefined}
      />
    </Page>
  );
}
