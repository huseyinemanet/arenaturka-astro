import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Button } from "./ui/button";
import { NativeSelect } from "./ui/native-select";
import { Toaster, toast } from "./ui/toast";
import { IconCheckOutline12 } from "nucleo-ui-outline-12/components/IconCheckOutline12";
import {
  experiences,
  platformGroups,
  cleanPreferences,
} from "../lib/games/recommendations.mjs";
import { genres, themes } from "../lib/games/taxonomy.mjs";
import "../styles/game-advisor.css";
type Game = {
  id: number;
  name: string;
  href: string;
  image: string;
  genres: string[];
  traits: string[];
  reasons: string[];
  languages: string[];
  hours: number;
  summary: string;
  releases: { platform: string }[];
  release: number;
};
type Prefs = {
  platforms: string[];
  moods: string[];
  mode: string;
  languages: string[];
  free: boolean;
  genre: string;
  duration: string;
  exclude: string[];
  seed: number;
  traits: string[];
};
const empty: Prefs = {
  platforms: [],
  moods: [],
  mode: "",
  languages: [],
  free: false,
  genre: "",
  duration: "",
  exclude: [],
  seed: 0,
  traits: [],
};
const modes: Record<string, string> = {
  "Single player": "Tek başıma",
  "Co-operative": "Birlikte, iş birliği yaparak",
  "Split screen": "Aynı ekranda birlikte",
  Multiplayer: "Diğer oyuncularla",
};
const lang: Record<string, string> = {
  Interface: "Türkçe arayüz",
  Subtitles: "Türkçe altyazı",
  Audio: "Türkçe seslendirme",
};
const duration: Record<string, string> = {
  evening: "Bir akşamda bitireyim",
  weekend: "Hafta sonu bitireyim",
  long: "Uzun bir maceraya başlayayım",
};
const key = "arena-advisor-v1";
export default function GameAdvisor() {
  const [p, setP] = useState<Prefs>(empty),
    [step, setStep] = useState(0),
    [mode, setMode] = useState("recommend"),
    [ready, setReady] = useState(false),
    [result, setResult] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [games, setGames] = useState<Game[]>([]),
    [upcoming, setUpcoming] = useState<Game[]>([]),
    [saved, setSaved] = useState<Game[]>([]),
    [hidden, setHidden] = useState<number[]>([]),
    [seen, setSeen] = useState<number[]>([]),
    [recent, setRecent] = useState<Game[]>([]);
  const [query, setQuery] = useState(""),
    [matches, setMatches] = useState<Game[]>([]),
    [seed, setSeed] = useState<Game | null>(null),
    [sidebar, setSidebar] = useState<HTMLElement | null>(null);
  const request = useRef(0),
    heading = useRef<HTMLHeadingElement>(null),
    tabs = useRef<HTMLDivElement>(null);
  useEffect(() => {
    setSidebar(document.getElementById("advisor-sidebar"));
    try {
      const s = JSON.parse(localStorage.getItem(key) || "{}");
      if (s.p) setP({ ...empty, ...cleanPreferences(s.p) });
      if (Array.isArray(s.saved)) setSaved(s.saved.slice(-100));
      if (Array.isArray(s.hidden))
        setHidden(s.hidden.filter(Number.isSafeInteger).slice(-2000));
      if (Array.isArray(s.seen))
        setSeen(s.seen.filter(Number.isSafeInteger).slice(-2000));
      if (Array.isArray(s.recent)) setRecent(s.recent.slice(0, 6));
    } catch {}
    setReady(true);
    const id = Number(new URLSearchParams(location.search).get("benzer"));
    if (id > 0) {
      setMode("similar");
      setP((v) => ({ ...v, seed: id, traits: [] }));
    }
  }, []);
  useEffect(() => {
    if (!p.seed) return;
    const controller = new AbortController();
    fetch("/api/ne-oynasam?id=" + p.seed, { signal: controller.signal })
      .then((r) => {
        if (!r.ok) throw Error();
        return r.json();
      })
      .then((data) => setSeed(data.game))
      .catch(() => {});
    return () => controller.abort();
  }, [p.seed]);
  useEffect(() => {
    if (!ready) return;
    try {
      localStorage.setItem(
        key,
        JSON.stringify({ p, saved, hidden, seen, recent }),
      );
    } catch {
      /* In-memory use remains available. */
    }
  }, [p, saved, hidden, seen, recent, ready]);
  useEffect(() => {
    const node = tabs.current;
    if (!node) return;
    const update = () => {
      const active = node.querySelector<HTMLElement>('[aria-selected="true"]');
      if (active) {
        node.style.setProperty("--tab-x", active.offsetLeft + "px");
        node.style.setProperty("--tab-width", active.offsetWidth + "px");
      }
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, [mode]);
  useEffect(() => {
    const controller = new AbortController();
    if (query.trim().length < 2) {
      setMatches([]);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(
          "/api/ne-oynasam?q=" + encodeURIComponent(query),
          { signal: controller.signal },
        );
        if (!response.ok) throw Error();
        const data = await response.json();
        setMatches(data.games);
      } catch (e) {
        if (!controller.signal.aborted)
          setError("Oyun araması yapılamadı. Tekrar deneyebilirsin.");
      }
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);
  const update = (field: keyof Prefs, value: any) =>
    setP((v) => ({ ...v, [field]: value }));
  const toggle = (
    field: "platforms" | "moods" | "languages" | "exclude" | "traits",
    value: string,
  ) =>
    update(
      field,
      p[field].includes(value)
        ? p[field].filter((x) => x !== value)
        : [...p[field], value],
    );
  const focus = () => setTimeout(() => heading.current?.focus(), 0);
  const go = (n: number) => {
    if (n === 1)
      document.dispatchEvent(
        new CustomEvent("arena:advisor", { detail: { event: "start" } }),
      );
    setStep(n);
    setResult(false);
    focus();
  };
  async function suggest(preferences = p, excluded = hidden, method = mode) {
    const token = ++request.current;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(
        "/api/ne-oynasam?" +
          new URLSearchParams({
            p: JSON.stringify({
              ...preferences,
              seed: method === "similar" ? preferences.seed : 0,
              traits: method === "similar" ? preferences.traits : [],
              hidden: excluded.slice(-500),
              seen: seen.slice(-500),
            }),
            mode: method,
          }),
      );
      if (!response.ok) throw Error();
      const data = await response.json();
      if (token !== request.current) return;
      setGames(data.games);
      setUpcoming(data.upcoming);
      setSeen((v) =>
        [...new Set([...v, ...data.games.map((g: Game) => g.id)])].slice(-2000),
      );
      setResult(true);
      focus();
      document.dispatchEvent(
        new CustomEvent("arena:advisor", {
          detail: { event: "results", count: data.games.length },
        }),
      );
    } catch {
      if (token === request.current)
        setError(
          "Öneriler yüklenemedi. Tercihlerin duruyor; tekrar deneyebilirsin.",
        );
    } finally {
      if (token === request.current) setBusy(false);
    }
  }
  function changeMode(value: string) {
    request.current++;
    setBusy(false);
    setError("");
    setMode(value);
    setResult(false);
  }
  function selectGame(g: Game) {
    setSeed(g);
    setP((v) => ({ ...v, seed: g.id, traits: [] }));
    setQuery("");
    setMatches([]);
  }
  function save(g: Game) {
    const before = saved,
      on = saved.some((x) => x.id === g.id);
    setSaved(
      on ? saved.filter((x) => x.id !== g.id) : [...saved, g].slice(-100),
    );
    toast.add({
      title:
        g.name +
        (on ? " kaydedilenlerden çıkarıldı." : " bu cihazda kaydedildi."),
      type: "success",
      actionProps: { children: "Geri al", onClick: () => setSaved(before) },
    });
  }
  function dismiss(g: Game) {
    const before = hidden,
      next = [...new Set([...hidden, g.id])];
    setHidden(next);
    setGames((v) => v.filter((x) => x.id !== g.id));
    toast.add({
      title: g.name + " tekrar önerilmeyecek.",
      type: "success",
      actionProps: {
        children: "Geri al",
        onClick: () => {
          setHidden(before);
          setGames((v) => [g, ...v].slice(0, 7));
        },
      },
    });
  }
  const open = (g: Game) => {
    setRecent((v) => [g, ...v.filter((x) => x.id !== g.id)].slice(0, 6));
    document.dispatchEvent(
      new CustomEvent("arena:advisor", {
        detail: { event: "open", gameId: g.id },
      }),
    );
  };
  const choice = (
    label: string,
    on: boolean,
    click: () => void,
    description?: string,
  ) => (
    <button
      type="button"
      className="na-choice"
      aria-pressed={on}
      onClick={click}
    >
      <span>
        {on && <IconCheckOutline12 aria-hidden="true" />}
        {label}
      </span>
      {description && <small>{description}</small>}
    </button>
  );
  const platforms = (
    <div className="na-platforms">
      {Object.entries(platformGroups).map(([group, values]) => (
        <fieldset key={group}>
          <legend>{group}</legend>
          <div className="na-choices">
            {values.map((value) => (
              <span key={value}>
                {choice(value, p.platforms.includes(value), () =>
                  toggle("platforms", value),
                )}
              </span>
            ))}
          </div>
        </fieldset>
      ))}
      {choice("Fark etmez", !p.platforms.length, () => update("platforms", []))}
    </div>
  );
  const extras = (
    <div className="na-fields">
      <fieldset>
        <legend>Türkçe desteği</legend>
        <div className="na-choices">
          {Object.entries(lang).map(([v, l]) => (
            <span key={v}>
              {choice(l, p.languages.includes(v), () => toggle("languages", v))}
            </span>
          ))}
        </div>
      </fieldset>
      <label>
        Oyun türü
        <NativeSelect
          value={p.genre}
          onChange={(e) => update("genre", e.target.value)}
        >
          <option value="">Fark etmez</option>
          {Object.entries(genres).map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </NativeSelect>
      </label>
      {choice("Yalnızca ücretsiz oyunlar", p.free, () =>
        update("free", !p.free),
      )}
      <fieldset>
        <legend>İstemediklerim</legend>
        <div className="na-choices">
          {[
            ["Horror", "Korku"],
            ["Multiplayer", "Çok oyunculu"],
            ["early", "Erken erişim"],
          ].map(([v, l]) => (
            <span key={v}>
              {choice(l, p.exclude.includes(v), () => toggle("exclude", v))}
            </span>
          ))}
        </div>
      </fieldset>
    </div>
  );
  const summary = (
    <div className="na-side">
      <h2>Tercihlerin</h2>
      {[
        [0, "Platform", p.platforms.join(", ")],
        [1, "Deneyim", p.moods.map((m) => experiences[m]?.[1]).join(", ")],
        [2, "Oyun modu", modes[p.mode]],
        [3, "Süre", duration[p.duration]],
        [
          4,
          "Diğer",
          [
            ...p.languages.map((l) => lang[l]),
            p.free ? "Ücretsiz" : "",
            genres[p.genre],
          ]
            .filter(Boolean)
            .join(", "),
        ],
      ].map(([n, l, v]) => (
        <button
          key={String(l)}
          onClick={() => {
            changeMode("recommend");
            go(Number(n));
          }}
        >
          <span>{l}</span>
          <strong>{v || "Fark etmez"}</strong>
        </button>
      ))}
      <Button
        variant="ghost"
        onClick={() => {
          setP(empty);
          setSeed(null);
          go(0);
        }}
      >
        Tercihleri sıfırla
      </Button>
      <hr />
      <h2>Hızlı öneriler</h2>
      {[
        ["Ücretsiz PC oyunları", { platforms: ["PC"], free: true }],
        ["Türkçe destekli oyunlar", { languages: ["Interface"] }],
        ["Birlikte oynanacak oyunlar", { mode: "Co-operative" }],
        ["Hikaye odaklı oyunlar", { moods: ["story"] }],
        ["Korku oyunları", { moods: ["horror"] }],
        ["Hafta sonu bitirilecek oyunlar", { duration: "weekend" }],
      ].map(([label, values]) => (
        <button
          key={String(label)}
          onClick={() => {
            const next = { ...empty, ...(values as object) };
            setP(next);
            changeMode("recommend");
            void suggest(next, hidden, "recommend");
          }}
        >
          {String(label)}
          <span aria-hidden="true">›</span>
        </button>
      ))}
      {recent.length > 0 && (
        <>
          <hr />
          <h2>Son keşfettiklerin</h2>
          {recent.map((g) => (
            <a key={g.id} href={g.href}>
              {g.name}
            </a>
          ))}
        </>
      )}
      {saved.length > 0 && (
        <>
          <hr />
          <h2>Kaydettiklerin</h2>
          {saved.map((g) => (
            <a key={g.id} href={g.href}>
              {g.name}
            </a>
          ))}
        </>
      )}
      <small>Tercihlerin ve listelerin bu tarayıcıda saklanır.</small>
      {hidden.length > 0 && (
        <Button
          variant="ghost"
          onClick={() => {
            setHidden([]);
            toast.add({ title: "Gizlediğin oyunlar yeniden önerilebilir." });
          }}
        >
          Gizlenen oyunları geri getir ({hidden.length})
        </Button>
      )}
    </div>
  );
  function card(g: Game, main = false) {
    return (
      <article className={main ? "na-best" : "na-card"} key={g.id}>
        <a href={g.href} onClick={() => open(g)} className="na-cover">
          {g.image ? (
            <img
              src={g.image}
              alt={g.name}
              width="264"
              height="352"
              loading="lazy"
            />
          ) : (
            <span>{g.name}</span>
          )}
        </a>
        <div>
          {main && (
            <small className="na-eyebrow">
              {mode === "surprise" ? "SÜRPRİZ ÖNERİ" : "EN İYİ EŞLEŞME"}
            </small>
          )}
          <h3>
            <a href={g.href} onClick={() => open(g)}>
              {g.name}
            </a>
          </h3>
          <p>{g.genres.map((x) => genres[x] || x).join(" · ")}</p>
          {main && (
            <>
              <p>
                {[...new Set(g.releases.map((r) => r.platform))].join(" · ")}
              </p>
              {g.hours > 0 && (
                <p>Ana hikaye: yaklaşık {Math.round(g.hours)} saat</p>
              )}
              {g.languages.length > 0 && (
                <p>{g.languages.map((l) => lang[l] || l).join(" · ")}</p>
              )}
              {g.summary && <p>{g.summary}</p>}
              <h4>Neden önerdik?</h4>
              <ul>
                {g.reasons.map((r) => (
                  <li key={r}>
                    <IconCheckOutline12 aria-hidden="true" />
                    {r}
                  </li>
                ))}
              </ul>
            </>
          )}
          <div className="na-actions">
            <Button asChild>
              <a href={g.href} onClick={() => open(g)}>
                Oyunu incele
              </a>
            </Button>
            <Button
              variant="outline"
              aria-pressed={saved.some((x) => x.id === g.id)}
              onClick={() => save(g)}
            >
              {saved.some((x) => x.id === g.id) ? "Kaydedildi" : "Kaydet"}
            </Button>
          </div>
          <div className="na-feedback">
            <button onClick={() => dismiss(g)}>Oynadım</button>
            <button onClick={() => dismiss(g)}>İlgimi çekmedi</button>
            <button
              onClick={() => {
                selectGame(g);
                changeMode("similar");
              }}
            >
              Bunun gibi öner
            </button>
          </div>
        </div>
      </article>
    );
  }
  return (
    <div className="na">
      <Toaster />
      <div
        className="na-tabs"
        ref={tabs}
        role="tablist"
        aria-label="Keşif yöntemi"
      >
        {[
          ["recommend", "Bana oyun öner"],
          ["similar", "Benzerini bul"],
          ["surprise", "Beni şaşırt"],
        ].map(([v, l], i) => (
          <button
            role="tab"
            id={"tab-" + v}
            aria-controls="advisor-panel"
            tabIndex={mode === v ? 0 : -1}
            aria-selected={mode === v}
            key={v}
            onClick={() => changeMode(v)}
            onKeyDown={(e) => {
              if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) {
                e.preventDefault();
                const n =
                  e.key === "Home"
                    ? 0
                    : e.key === "End"
                      ? 2
                      : (i + (e.key === "ArrowRight" ? 1 : 2)) % 3;
                const v = ["recommend", "similar", "surprise"][n];
                changeMode(v);
                document.getElementById("tab-" + v)?.focus();
              }
            }}
          >
            {l}
          </button>
        ))}
      </div>
      <details className="na-mobile-summary">
        <summary>Tercihlerin ve hızlı öneriler</summary>
        {summary}
      </details>
      {sidebar && createPortal(summary, sidebar)}
      <section
        id="advisor-panel"
        role="tabpanel"
        aria-labelledby={"tab-" + mode}
        aria-busy={busy}
      >
        {error && (
          <p role="alert" className="na-error">
            {error}
          </p>
        )}
        {result ? (
          <>
            <div className="na-result-heading">
              <h2 tabIndex={-1} ref={heading}>
                Sana uygun oyunlar
              </h2>
              <Button variant="outline" onClick={() => go(0)}>
                Tercihleri düzenle
              </Button>
            </div>
            {games.length ? (
              <>
                {card(games[0], true)}
                {games.length > 1 && (
                  <>
                    <h2>Bunları da sevebilirsin</h2>
                    <div className="na-grid">
                      {games.slice(1).map((g) => card(g))}
                    </div>
                  </>
                )}
              </>
            ) : (
              <div className="na-empty">
                <h3>Bu koşullarla yeni bir oyun bulamadık.</h3>
                <p>
                  Zorunlu tercihlerini değiştirmedik. Platform, dil veya süre
                  seçimini genişletebilirsin.
                </p>
                <Button onClick={() => go(0)}>Tercihleri düzenle</Button>
              </div>
            )}
            <Button disabled={busy} onClick={() => suggest()}>
              {busy
                ? "Oyunlar seçiliyor…"
                : mode === "surprise"
                  ? "Başka bir oyun seç"
                  : "Daha fazla öner"}
            </Button>
            {upcoming.length > 0 && (
              <section className="na-upcoming">
                <h2>Yakında çıkacak ve sevebileceğin oyunlar</h2>
                <p>
                  Bu oyunlar seçtiğin platformlarda henüz oynanabilir değil.
                </p>
                {upcoming.map((g) => (
                  <article key={g.id}>
                    <a href={g.href} onClick={() => open(g)}>
                      {g.name}
                    </a>
                    <span>
                      {new Date(g.release).toLocaleDateString("tr-TR")}
                    </span>
                    <a href={g.href + "#gp-release-title"}>
                      Takip et ve takvime ekle
                    </a>
                  </article>
                ))}
                <a href="/oyun-cikis-takvimi">Çıkış takvimine git</a>
              </section>
            )}
          </>
        ) : mode === "recommend" ? (
          <>
            <div className="na-progress">
              <span>Adım {step + 1} / 5</span>
              <progress max="5" value={step + 1} />
            </div>
            <h2 tabIndex={-1} ref={heading}>
              {
                [
                  "Nerede oynayacaksın?",
                  "Nasıl bir oyun havasındasın?",
                  "Kiminle oynayacaksın?",
                  "Ne kadar zaman ayırmak istiyorsun?",
                  "Özellikle istediğin bir şey var mı?",
                ][step]
              }
            </h2>
            {step === 0 ? (
              <>
                <p>Birden fazla platform seçebilirsin.</p>
                {platforms}
              </>
            ) : step === 1 ? (
              <>
                <p>
                  Birden fazla deneyim seçebilirsin. Eşleştirmeler oyunların tür
                  ve tema bilgilerine dayanır.
                </p>
                <div className="na-choices">
                  {Object.entries(experiences).map(([v, [l, d]]) => (
                    <span key={v}>
                      {choice(
                        l,
                        p.moods.includes(v),
                        () => toggle("moods", v),
                        d,
                      )}
                    </span>
                  ))}
                  {choice("Fark etmez", !p.moods.length, () =>
                    update("moods", []),
                  )}
                </div>
              </>
            ) : step === 2 ? (
              <>
                <div className="na-choices">
                  {Object.entries(modes).map(([v, l]) => (
                    <span key={v}>
                      {choice(l, p.mode === v, () => update("mode", v))}
                    </span>
                  ))}
                  {choice("Fark etmez", !p.mode, () => update("mode", ""))}
                </div>
                <p className="na-note">
                  İş birlikli modun yerel/çevrimiçi ayrımı ve kişi sayısı her
                  oyunda doğrulanmış değil. Satın almadan önce oyun profilindeki
                  bilgileri kontrol et.
                </p>
              </>
            ) : step === 3 ? (
              <>
                <p>
                  Oyunun tamamı için, kayıtlı ortalama ana hikaye süresini
                  kullanıyoruz.
                </p>
                <div className="na-choices">
                  {Object.entries(duration).map(([v, l]) => (
                    <span key={v}>
                      {choice(
                        l,
                        p.duration === v,
                        () => update("duration", v),
                        v === "evening"
                          ? "5 saate kadar"
                          : v === "weekend"
                            ? "15 saate kadar"
                            : "30 saat ve üzeri",
                      )}
                    </span>
                  ))}
                  {choice("Fark etmez", !p.duration, () =>
                    update("duration", ""),
                  )}
                </div>
                <p className="na-note">
                  Tek oturum süresi, toplam bitirme süresinden farklıdır. Oturum
                  verileri henüz yeterli olmadığı için bu filtreyi sunmuyoruz.
                </p>
              </>
            ) : (
              extras
            )}
            <div className="na-footer">
              <Button
                variant="outline"
                disabled={step === 0 || busy}
                onClick={() => go(step - 1)}
              >
                Geri
              </Button>
              <Button
                disabled={!ready || busy}
                onClick={() => (step === 4 ? suggest() : go(step + 1))}
              >
                {busy
                  ? "Oyunlar seçiliyor…"
                  : step === 4
                    ? "Oyunları öner"
                    : "Devam"}
              </Button>
            </div>
          </>
        ) : mode === "similar" ? (
          <>
            <h2 tabIndex={-1} ref={heading}>
              Benzerini bul
            </h2>
            <p>Sevdiğin bir oyunu yaz, benzer tür ve temaları keşfet.</p>
            <label className="na-search">
              Oyun ara
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Örneğin: GTA"
                autoComplete="off"
              />
            </label>
            <ul className="na-search-results">
              {matches.map((g) => (
                <li key={g.id}>
                  <button onClick={() => selectGame(g)}>
                    {g.image && (
                      <img src={g.image} width="36" height="48" alt="" />
                    )}
                    {g.name}
                  </button>
                </li>
              ))}
            </ul>
            {p.seed > 0 && (
              <>
                <h3>{seed?.name || "Oyun profilinden seçtiğin oyun"}</h3>
                <p>Bu oyunda en çok neyi sevdin?</p>
                <div className="na-choices">
                  {seed?.traits.map((t) => (
                    <span key={t}>
                      {choice(
                        genres[t] || themes[t] || t,
                        p.traits.includes(t),
                        () => toggle("traits", t),
                      )}
                    </span>
                  ))}
                  {choice("Genel olarak her şeyini", !p.traits.length, () =>
                    update("traits", []),
                  )}
                </div>
                <Button disabled={busy} onClick={() => suggest()}>
                  Benzer oyunları bul
                </Button>
              </>
            )}
            <details>
              <summary>Platform ve diğer tercihler</summary>
              {platforms}
              {extras}
            </details>
          </>
        ) : (
          <>
            <h2 tabIndex={-1} ref={heading}>
              Beni şaşırt
            </h2>
            <p>Bugün farklı bir oyun keşfetmeye ne dersin?</p>
            {platforms}
            <div className="na-choices">
              {choice("Yalnızca ücretsiz oyunlar", p.free, () =>
                update("free", !p.free),
              )}
              {choice("Türkçe arayüz", p.languages.includes("Interface"), () =>
                toggle("languages", "Interface"),
              )}
            </div>
            <Button disabled={!ready || busy} onClick={() => suggest()}>
              {busy ? "Oyun seçiliyor…" : "Bir oyun seç"}
            </Button>
          </>
        )}
      </section>
    </div>
  );
}
