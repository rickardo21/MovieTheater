import { useCallback, useEffect, useState } from "react";
import { Page, Navbar, NavLeft, NavRight, Block, Button } from "framework7-react";
import Hero, { type HeroSlide } from "../components/Hero";
import ProfileButton from "../components/ProfileButton";
import Rail, { RailSkeleton, type RailEntry } from "../components/Rail";
import { apiGet, type MediaType, type Paged, type TitleItem } from "../lib/api";

interface SectionDef {
  key: string;
  title: string;
  path: string;
  mediaType: MediaType;
  ranked: boolean;
}

const SECTIONS: SectionDef[] = [
  { key: "tv-top", title: "Top 10 serie", path: "/api/tmdb/tv/popular", mediaType: "tv", ranked: true },
  { key: "movie-top", title: "Top 10 film", path: "/api/tmdb/movies/popular", mediaType: "movie", ranked: true },
  { key: "movie-now", title: "Al cinema", path: "/api/tmdb/movies/now-playing", mediaType: "movie", ranked: false },
  { key: "tv-air", title: "In onda oggi", path: "/api/tmdb/tv/airing-today", mediaType: "tv", ranked: false },
];

interface LoadedSection extends SectionDef {
  entries: RailEntry[];
}

// Le pagine del hero: i primi film e le prime serie, alternati
function buildSlides(sections: LoadedSection[]): HeroSlide[] {
  const movies = sections.find((s) => s.key === "movie-top")?.entries ?? [];
  const shows = sections.find((s) => s.key === "tv-top")?.entries ?? [];
  const slides: HeroSlide[] = [];
  for (let i = 0; i < 4; i++) {
    if (movies[i]) slides.push({ item: movies[i].item, mediaType: "movie", rank: i + 1 });
    if (shows[i]) slides.push({ item: shows[i].item, mediaType: "tv", rank: i + 1 });
  }
  return slides.filter((s) => s.item.poster_path || s.item.backdrop_path);
}

export default function HomePage() {
  const [sections, setSections] = useState<LoadedSection[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    return Promise.all(
      SECTIONS.map(async (s) => {
        const data = await apiGet<Paged<TitleItem>>(s.path);
        const entries = data.results.slice(0, 10).map((item) => ({ item, mediaType: s.mediaType }));
        return { ...s, entries };
      })
    )
      .then(setSections)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : "Errore"))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const slides = buildSlides(sections);

  return (
    <Page name="home" className="hero-page">
      <Navbar transparent>
        <NavLeft>
          <span className="home-title">Inizio</span>
        </NavLeft>
        <NavRight>
          <ProfileButton />
        </NavRight>
      </Navbar>

      {slides.length > 0 ? <Hero slides={slides} /> : <div className="hero hero-empty" />}

      {loading && sections.length === 0 && (
        <>
          <RailSkeleton />
          <RailSkeleton />
        </>
      )}

      {error && (
        <Block className="empty-state">
          <h3>Impossibile caricare i contenuti</h3>
          <p>{error}</p>
          <Button round tonal text="Riprova" onClick={load} />
        </Block>
      )}

      {sections.map((s) => (
        <Rail key={s.key} title={s.title} entries={s.entries} ranked={s.ranked} />
      ))}
    </Page>
  );
}
