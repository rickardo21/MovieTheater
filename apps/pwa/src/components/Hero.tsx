import { useState, type UIEvent } from "react";
import { Button } from "framework7-react";
import { img, titleOf, yearOf, type MediaType, type TitleItem } from "../lib/api";
import { isInList, toggleInList, useLibrary } from "../lib/store";

export interface HeroSlide {
  item: TitleItem;
  mediaType: MediaType;
  rank: number;
}

// Hero a tutta altezza con pagine scorrevoli e puntini, come nella schermata Inizio di riferimento
export default function Hero({ slides }: { slides: HeroSlide[] }) {
  const library = useLibrary();
  const [index, setIndex] = useState(0);

  const onScroll = (e: UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    if (el.clientWidth > 0) setIndex(Math.round(el.scrollLeft / el.clientWidth));
  };

  return (
    <div className="hero">
      <div className="hero-track" onScroll={onScroll}>
        {slides.map((s) => {
          const art = img(s.item.poster_path ?? s.item.backdrop_path, "w780");
          const kind = s.mediaType === "movie" ? "Film" : "Serie";
          const saved = {
            type: s.mediaType,
            id: s.item.id,
            title: titleOf(s.item),
            poster: s.item.poster_path,
            backdrop: s.item.backdrop_path,
          };
          const inList = isInList(library, s.mediaType, s.item.id);
          return (
            <div className="hero-slide" key={`${s.mediaType}-${s.item.id}`}>
              {art && <img src={art} alt="" className="hero-art" />}
              <div className="hero-body">
                <h2 className="hero-title">{titleOf(s.item)}</h2>
                <p className="hero-meta">
                  {kind}
                  {yearOf(s.item) ? ` · ${yearOf(s.item)}` : ""}
                </p>
                <p className="hero-rank">
                  #{s.rank} {s.mediaType === "movie" ? "tra i film" : "tra le serie"} del momento
                </p>
                <div className="hero-actions">
                  <Button
                    round
                    fill
                    large
                    href={`/detail/${s.mediaType}/${s.item.id}/`}
                    text="Riproduci"
                    iconIos="f7:play_fill"
                    iconMd="material:play_arrow"
                  />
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
              </div>
            </div>
          );
        })}
      </div>
      <div className="hero-dots" aria-hidden="true">
        {slides.map((s, i) => (
          <span key={`${s.mediaType}-${s.item.id}`} className={i === index ? "hero-dot hero-dot-active" : "hero-dot"} />
        ))}
      </div>
    </div>
  );
}
