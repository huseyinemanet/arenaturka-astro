import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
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
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "./ui/dropdown-menu";
import { Input } from "./ui/input";
import { Separator } from "./ui/separator";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "./ui/dialog";
import { NUCLEO_STROKE_WIDTH } from "../lib/nucleo-manifest.mjs";
import "../styles/calendar.css";
import "../styles/game-directory.css";
import { IconLaptopOutline12 as LaptopIcon } from "nucleo-ui-outline-12/components/IconLaptopOutline12";
import { IconGamepadOutline12 as GamepadIcon } from "nucleo-ui-outline-12/components/IconGamepadOutline12";
import { IconMobileOutline12 as MobileIcon } from "nucleo-ui-outline-12/components/IconMobileOutline12";
import { IconBoltLightningOutline12 as BoltIcon } from "nucleo-ui-outline-12/components/IconBoltLightningOutline12";
import { IconGlobe2Outline12 as GlobeIcon } from "nucleo-ui-outline-12/components/IconGlobe2Outline12";
import { IconFileOutline12 as FileIcon } from "nucleo-ui-outline-12/components/IconFileOutline12";
import { IconBoxOutline12 as BoxIcon } from "nucleo-ui-outline-12/components/IconBoxOutline12";
import { IconEyeOutline12 as EyeIcon } from "nucleo-ui-outline-12/components/IconEyeOutline12";
import { IconCalculator3Outline12 as ThinkIcon } from "nucleo-ui-outline-12/components/IconCalculator3Outline12";
import { IconUserOutline12 as UserIcon } from "nucleo-ui-outline-12/components/IconUserOutline12";
import { IconClockOutline12 as ClockIcon } from "nucleo-ui-outline-12/components/IconClockOutline12";
import { IconGearOutline12 as SettingsIcon } from "nucleo-ui-outline-12/components/IconGearOutline12";
import { IconMagnifierOutline12 as SearchIcon } from "nucleo-ui-outline-12/components/IconMagnifierOutline12";
import { IconStarOutline12 as StarIcon } from "nucleo-ui-outline-12/components/IconStarOutline12";
import { IconArrowLeftOutline12 as LeftIcon } from "nucleo-ui-outline-12/components/IconArrowLeftOutline12";
import { IconArrowRightOutline12 as RightIcon } from "nucleo-ui-outline-12/components/IconArrowRightOutline12";
import { IconChevronRightOutline12 as ChevronIcon } from "nucleo-ui-outline-12/components/IconChevronRightOutline12";
import { IconRefreshClockwiseOutline12 as RefreshIcon } from "nucleo-ui-outline-12/components/IconRefreshClockwiseOutline12";
import { IconCalendarOutline12 as CalendarIcon } from "nucleo-ui-outline-12/components/IconCalendarOutline12";
import { IconDotsOutline12 as DotsIcon } from "nucleo-ui-outline-12/components/IconDotsOutline12";
import { Progress } from "./ui/progress";
import { IconXmarkOutline12 as ClearIcon } from "nucleo-ui-outline-12/components/IconXmarkOutline12";
import "../styles/game-advisor.css";
const iconProps = {
  "aria-hidden": true as const,
  strokeWidth: NUCLEO_STROKE_WIDTH,
};
const steps = ["Platform", "Deneyim", "Oyun modu", "Süre", "Tercihler"];
const moodIcons: Record<string, ReactNode> = {
  action: <BoltIcon {...iconProps} />,
  story: <FileIcon {...iconProps} />,
  explore: <GlobeIcon {...iconProps} />,
  build: <BoxIcon {...iconProps} />,
  horror: <EyeIcon {...iconProps} />,
  think: <ThinkIcon {...iconProps} />,
};
const platformIcons: Record<string, ReactNode> = {
  PC: <LaptopIcon {...iconProps} />,
  PlayStation: <GamepadIcon {...iconProps} />,
  Xbox: <GamepadIcon {...iconProps} />,
  Nintendo: <GamepadIcon {...iconProps} />,
  Mobil: <MobileIcon {...iconProps} />,
};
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
  const [mobileSummary, setMobileSummary] = useState(false);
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
  const [searchBusy, setSearchBusy] = useState(false);
  const [query, setQuery] = useState(""),
    [matches, setMatches] = useState<Game[]>([]),
    [seed, setSeed] = useState<Game | null>(null),
    [sidebar, setSidebar] = useState<HTMLElement | null>(null);
  const request = useRef(0),
    heading = useRef<HTMLHeadingElement>(null),
    tabs = useRef<HTMLDivElement>(null),
    searchInput = useRef<HTMLInputElement>(null);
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
      setSearchBusy(false);
      return;
    }
    setSearchBusy(true);
    setError("");
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(
          "/api/ne-oynasam?q=" + encodeURIComponent(query),
          { signal: controller.signal },
        );
        if (!response.ok) throw Error();
        const data = await response.json();
        if (!controller.signal.aborted) setMatches(data.games);
      } catch (e) {
        if (!controller.signal.aborted)
          setError("Oyun araması yapılamadı. Tekrar deneyebilirsin.");
      }
      finally {
        if (!controller.signal.aborted) setSearchBusy(false);
      }
    }, 120);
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
    setMobileSummary(false);
    if (n === 1)
      document.dispatchEvent(
        new CustomEvent("arena:advisor", { detail: { event: "start" } }),
      );
    setStep(n);
    setResult(false);
    focus();
  };
  async function suggest(preferences = p, excluded = hidden, method = mode) {
    setMobileSummary(false);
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
    icon?: ReactNode,
  ) => (
    <Button
      type="button"
      variant="outline"
      size="wrap"
      className="na-choice h-full min-h-16 w-full justify-start gap-3 px-4 py-2 text-left has-[>svg]:px-4 aria-pressed:border-primary aria-pressed:bg-background aria-pressed:text-primary max-sm:items-start max-sm:gap-2 max-sm:px-3 max-sm:py-2 max-sm:has-[>svg]:px-3"
      aria-pressed={on}
      onClick={click}
    >
      {icon}
      <span>
        <strong>{label}</strong>
        {description && <small>{description}</small>}
      </span>
    </Button>
  );
  const platforms = (
    <div className="na-platforms">
      <div className="na-choices na-platform-grid">
        {Object.entries(platformGroups).map(([group, values]) => {
          const selected = values.filter((v) => p.platforms.includes(v));
          return (
            <span key={group}>
              {choice(
                group,
                !!selected.length,
                () =>
                  update(
                    "platforms",
                    selected.length
                      ? p.platforms.filter((v) => !values.includes(v))
                      : [...p.platforms, ...values],
                  ),
                group === "PC"
                  ? "Windows, macOS, Linux"
                  : group === "PlayStation"
                    ? "PS5 ve PS4"
                    : group === "Xbox"
                      ? "Series X|S ve One"
                      : group === "Nintendo"
                        ? "Switch ve Switch 2"
                        : "iOS ve Android",
                platformIcons[group],
              )}
            </span>
          );
        })}
        {choice(
          "Fark etmez",
          !p.platforms.length,
          () => update("platforms", []),
          "Tüm platformları keşfet",
          <GlobeIcon {...iconProps} />,
        )}
      </div>
      {Object.entries(platformGroups)
        .filter(([, values]) => values.some((v) => p.platforms.includes(v)))
        .map(([group, values]) => (
          <fieldset className="na-device-row" key={group}>
            <legend>{group}</legend>
            <div>
              {values.map((v) => (
                <Button
                  key={v}
                  size="default"
                  variant={p.platforms.includes(v) ? "secondary" : "outline"}
                  aria-pressed={p.platforms.includes(v)}
                  onClick={() => toggle("platforms", v)}
                >
                  {p.platforms.includes(v) && (
                    <IconCheckOutline12 {...iconProps} />
                  )}{" "}
                  {v === "PC" ? "Windows" : v}
                </Button>
              ))}
            </div>
          </fieldset>
        ))}
    </div>
  );
  const extras = (
    <div className="rc-filter-body na-fields">
      <fieldset>
        <legend>Türkçe desteği</legend>
        <div>
          {Object.entries(lang).map(([v, l]) => (
            <label key={v}>
              <input
                type="checkbox"
                checked={p.languages.includes(v)}
                onChange={() => toggle("languages", v)}
              />
              {l}
            </label>
          ))}
        </div>
      </fieldset>
      <label className="na-select-label">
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
      <fieldset>
        <legend>Bütçe</legend>
        <label>
          <input
            type="checkbox"
            checked={p.free}
            onChange={() => update("free", !p.free)}
          />
          Yalnızca ücretsiz oyunlar
        </label>
      </fieldset>
      <fieldset>
        <legend>İstemediklerim</legend>
        <div>
          {[
            ["Horror", "Korku"],
            ["Multiplayer", "Çok oyunculu"],
            ["early", "Erken erişim"],
          ].map(([v, l]) => (
            <label key={v}>
              <input
                type="checkbox"
                checked={p.exclude.includes(v)}
                onChange={() => toggle("exclude", v)}
              />
              {l}
            </label>
          ))}
        </div>
      </fieldset>
    </div>
  );
  const summary = (
    <div className="na-side">
      <section className="sidebar-topics">
        <span className="sidebar-eyebrow">
          <SettingsIcon {...iconProps} /> SANA ÖZEL
        </span>
        <h2>Tercihlerin</h2>
        <ul>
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
            <li key={String(l)}>
              <Button
                variant="ghost"
                size="wrap"
                className="na-preference h-auto w-full items-start justify-between gap-3 rounded-md px-0 py-3 text-left font-normal has-[>svg]:px-0"
                onClick={() => {
                  changeMode("recommend");
                  go(Number(n));
                }}
              >
                {
                  [
                    <LaptopIcon {...iconProps} />,
                    <BoltIcon {...iconProps} />,
                    <UserIcon {...iconProps} />,
                    <ClockIcon {...iconProps} />,
                    <SettingsIcon {...iconProps} />,
                  ][Number(n)]
                }
                <span>
                  {l}
                  <small title={String(v || "Fark etmez")}>{v || "Fark etmez"}</small>
                </span>
                <ChevronIcon {...iconProps} />
              </Button>
            </li>
          ))}
        </ul>
        {Object.values(p).some((value) => Array.isArray(value) ? value.length > 0 : Boolean(value)) && <Button
          variant="outline"
          size="default"
          className="mt-3"
          onClick={() => {
            setP(empty);
            setSeed(null);
            go(0);
          }}
        >
          <RefreshIcon {...iconProps} />
          Tercihleri sıfırla
        </Button>}
      </section>
      {[
        [recent, "Son keşfettiklerin"],
        [saved, "Kaydettiklerin"],
      ].map(
        ([items, title]) =>
          (items as Game[]).length > 0 && (
            <Fragment key={title as string}>
              <Separator className="my-6 h-px w-full" />
              <section className="sidebar-section">
              <header>
                <h2>{title as string}</h2>
              </header>
              <ul className={title === "Kaydettiklerin" ? "sidebar-story-list na-saved-games" : "sidebar-story-list"}>
                {(items as Game[]).map((g) => (
                  <li key={g.id}>
                    <a href={g.href}>
                      {g.image && (
                        <img
                          className="rc-sidebar-cover"
                          src={g.image}
                          alt=""
                          width="66"
                          height="88"
                          loading="lazy"
                        />
                      )}
                      <span>
                        <h3>{g.name}</h3>
                      </span>
                    </a>
                  </li>
                ))}
              </ul>
              </section>
            </Fragment>
          ),
      )}
      {hidden.length > 0 && (
        <Button
          variant="ghost"
          size="wrap"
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
  const quickOptions = [
          ["Ücretsiz PC oyunları", { platforms: ["PC"], free: true }],
          ["Türkçe destekli oyunlar", { languages: ["Interface"] }],
          ["Birlikte oynanacak oyunlar", { mode: "Co-operative" }],
          ["Hikaye odaklı oyunlar", { moods: ["story"] }],
          ["Korku oyunları", { moods: ["horror"] }],
          ["Hafta sonu bitirilecek oyunlar", { duration: "weekend" }],
  ].map(([label, values]) => {
          const next = { ...empty, ...(values as object) };
          const active = mode === "recommend" && (Object.keys(empty) as (keyof Prefs)[]).every(key => {
            const current = p[key], expected = next[key];
            return Array.isArray(current) && Array.isArray(expected)
              ? current.length === expected.length && current.every(value => expected.includes(value))
              : current === expected;
          });
          return { label: String(label), next, active };
  });
  const activeQuickLabel = quickOptions.find(option => option.active)?.label;
  const quickPicks = (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="outline" size="default" />}>
        <BoltIcon {...iconProps} />
        {activeQuickLabel || "Hızlı öneriler"}
        <ChevronIcon {...iconProps} style={{ transform: "rotate(90deg)" }} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {quickOptions.map(({label, next, active}) => {
          return <DropdownMenuItem key={String(label)} onClick={() => {
            setP(next);
            changeMode("recommend");
            void suggest(next, hidden, "recommend");
          }}>
            <span>{String(label)}</span>
            <span className="ml-auto flex w-4 shrink-0 items-center justify-center">
              {active && <><IconCheckOutline12 {...iconProps} /><span className="sr-only">Seçili</span></>}
            </span>
          </DropdownMenuItem>;
        })}
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => {
          request.current++;
          setBusy(false);
          setError("");
          setP(empty);
          setSeed(null);
          setMode("recommend");
          go(0);
        }}>
          <RefreshIcon {...iconProps} />
          Seçimi temizle
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
  const filters = (
    <Dialog>
      <DialogTrigger render={<Button variant="outline" />}>
        <SettingsIcon {...iconProps} />
        Tercihler
      </DialogTrigger>
      <DialogContent className="rc-popup na-filter-popup sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Platform ve diğer tercihler</DialogTitle>
        </DialogHeader>
        <div className="na">
          {platforms}
          {extras}
        </div>
      </DialogContent>
    </Dialog>
  );
  function card(g: Game, main = false) {
    return (
      <article className={main ? "na-best" : "na-card"} key={g.id}>
        <a href={g.href} onClick={() => open(g)} className="gd-cover">
          {g.image ? (
            <img
              src={g.image}
              alt={g.name}
              width="264"
              height="352"
              loading="lazy"
            />
          ) : (
            <span>{g.name.slice(0, 1)}</span>
          )}
        </a>
        <div className="rc-info">
          {main && (
            <span className="na-match">
              <StarIcon {...iconProps} />
              {mode === "surprise" ? "Sürpriz öneri" : "En iyi eşleşme"}
            </span>
          )}
          <h3>
            <a className="rc-name" href={g.href} onClick={() => open(g)}>
              {g.name}
            </a>
          </h3>
          <p className="na-genres">
            {g.genres
              .slice(0, main ? 3 : 2)
              .map((x) => genres[x] || x)
              .join(" · ")}
          </p>
          {main && (
            <>
              <div className="rc-game-meta">
                <div className="rc-ports">
                  {[...new Set(g.releases.map((r) => r.platform))].map((v) => (
                    <span key={v}>
                      <GamepadIcon {...iconProps} />
                      {v}
                    </span>
                  ))}
                </div>
                {g.hours > 0 && (
                  <span className="rc-language">
                    <ClockIcon {...iconProps} />
                    Yaklaşık {Math.round(g.hours)} saat
                  </span>
                )}
              </div>
              {g.languages.length > 0 && (
                <p className="rc-language">
                  <GlobeIcon {...iconProps} />
                  {g.languages.map((l) => lang[l] || l).join(" · ")}
                </p>
              )}
              {g.summary && <p className="na-description">{g.summary}</p>}
              <div className="na-reasons">
                <h4>Neden önerdik?</h4>
                <ul>
                  {g.reasons.map((r) => (
                    <li key={r}>
                      <IconCheckOutline12 {...iconProps} />
                      <span>{r}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </>
          )}
          <div className="na-actions">
            <Button
              asChild
              variant={main ? "default" : "outline"}
              size="default"
            >
              <a href={g.href} onClick={() => open(g)}>
                {main ? "Oyunu incele" : "İncele"}
                <RightIcon {...iconProps} />
              </a>
            </Button>
            <Button
              variant="outline"
              size={main ? "default" : "icon"}
              title={saved.some((x) => x.id === g.id) ? "Kaydedildi" : "Kaydet"}
              aria-label={
                (saved.some((x) => x.id === g.id)
                  ? "Kaydedildi: "
                  : "Kaydet: ") + g.name
              }
              aria-pressed={saved.some((x) => x.id === g.id)}
              onClick={() => save(g)}
            >
              <StarIcon {...iconProps} />
              {main &&
                (saved.some((x) => x.id === g.id) ? "Kaydedildi" : "Kaydet")}
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger
                aria-label={"Diğer işlemler: " + g.name}
                render={
                  <Button variant="outline" size="icon" />
                }
              >
                <DotsIcon {...iconProps} />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="min-w-44">
                <DropdownMenuItem onClick={() => dismiss(g)}>
                  Oynadım
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => dismiss(g)}>
                  İlgimi çekmedi
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() => {
                    selectGame(g);
                    changeMode("similar");
                  }}
                >
                  Bunun gibi öner
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </article>
    );
  }
  return (
    <div className="rc na">
      <Toaster />
      <div
        className="rc-tabs na-tabs"
        ref={tabs}
        role="tablist"
        aria-label="Keşif yöntemi"
        data-animate=""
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
                const value = ["recommend", "similar", "surprise"][n];
                changeMode(value);
                document.getElementById("tab-" + value)?.focus();
              }
            }}
          >
            {l}
          </button>
        ))}
      </div>
      <div className="na-mobile-summary">
        <Dialog open={mobileSummary} onOpenChange={setMobileSummary}>
          <DialogTrigger render={<Button variant="outline" size="default" />}>
            <SettingsIcon {...iconProps} />
            Tercihlerin
          </DialogTrigger>
          <DialogContent className="rc-popup">
            <DialogHeader>
              <DialogTitle>Tercihlerin ve keşifler</DialogTitle>
            </DialogHeader>
            {summary}
          </DialogContent>
        </Dialog>
      </div>
      {sidebar && createPortal(summary, sidebar)}
      <section
        id="advisor-panel"
        role="tabpanel"
        aria-labelledby={"tab-" + mode}
        aria-busy={busy}
      >
        {!result && mode === "recommend" && <div className="na-quick-toolbar">{quickPicks}</div>}
        {error && (
          <p role="alert" className="na-error">
            {error}
          </p>
        )}
        {result ? (
          <>
            <header className="rc-title na-heading">
              <h2 tabIndex={-1} ref={heading}>
                Sana uygun oyunlar
              </h2>
              <div className="na-result-actions">
              {quickPicks}
              <Button variant="outline" size="default" onClick={() => go(0)}>
                <SettingsIcon {...iconProps} />
                Tercihleri düzenle
              </Button>
              </div>
            </header>
            {games.length ? (
              <>
                {card(games[0], true)}
                {games.length > 1 && (
                  <section className="rc rc-group rc-grid">
                    <h2>
                      Bunları da sevebilirsin
                      <small>{games.length - 1} oyun</small>
                    </h2>
                    <div className="rc-games">
                      {games.slice(1).map((g) => card(g))}
                    </div>
                  </section>
                )}
              </>
            ) : (
              <div className="na-empty">
                <SearchIcon {...iconProps} />
                <h3>Bu tercihlerle bir oyun bulamadık.</h3>
                <p>
                  Platform, dil veya süre seçimini genişleterek yeniden
                  deneyebilirsin.
                </p>
                <Button variant="outline" onClick={() => go(0)}>
                  Tercihleri düzenle
                </Button>
              </div>
            )}
            <div className="na-more">
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => suggest()}
              >
                <RefreshIcon {...iconProps} />
                {busy
                  ? "Oyunlar seçiliyor…"
                  : mode === "surprise"
                    ? "Başka bir oyun seç"
                    : "Daha fazla öner"}
              </Button>
            </div>
            {upcoming.length > 0 && (
              <section className="rc-group na-upcoming">
                <h2>
                  Yakında sevebileceğin oyunlar
                  <CalendarIcon {...iconProps} />
                </h2>
                <div className="rc-games">
                  {upcoming.map((g) => (
                    <article key={g.id}>
                      <a
                        className="gd-cover rc-cover"
                        href={g.href}
                        onClick={() => open(g)}
                      >
                        {g.image && (
                          <img
                            src={g.image}
                            alt={g.name}
                            width="96"
                            height="128"
                            loading="lazy"
                          />
                        )}
                      </a>
                      <div className="rc-info">
                        <a className="rc-name" href={g.href}>
                          {g.name}
                        </a>
                        <p className="rc-language">
                          <CalendarIcon {...iconProps} />
                          {new Date(g.release).toLocaleDateString("tr-TR", {
                            day: "numeric",
                            month: "long",
                            year: "numeric",
                          })}
                        </p>
                      </div>
                      <div className="na-upcoming-action">
                        <Button asChild variant="outline" size="default">
                          <a href={g.href + "#gp-release-title"}>
                            <CalendarIcon {...iconProps} />
                            Takvimde incele
                          </a>
                        </Button>
                      </div>
                    </article>
                  ))}
                </div>
                <a className="rc-earlier" href="/oyun-cikis-takvimi">
                  Çıkış takvimine git
                  <RightIcon {...iconProps} />
                </a>
              </section>
            )}
          </>
        ) : mode === "recommend" ? (
          <>
            <nav className="rc-strip na-steps" aria-label="Öneri adımları">
              <span
                className="na-step-pill"
                aria-hidden="true"
                style={{
                  transform: `translateX(calc(${step * 100}% + ${step * 4}px))`,
                }}
              />
              {steps.map((label, i) => (
                <a
                  href="#advisor-panel"
                  key={label}
                  className={step === i ? "chosen" : undefined}
                  aria-current={step === i ? "step" : undefined}
                  onClick={(e) => {
                    e.preventDefault();
                    go(i);
                  }}
                >
                  {
                    [
                      <LaptopIcon {...iconProps} />,
                      <BoltIcon {...iconProps} />,
                      <UserIcon {...iconProps} />,
                      <ClockIcon {...iconProps} />,
                      <SettingsIcon {...iconProps} />,
                    ][i]
                  }
                  <span>{label}</span>
                </a>
              ))}
            </nav>
            <header className="na-question">
              <Progress
                className="na-progress w-24"
                value={(step + 1) * 20}
                aria-label="Öneri adımları"
                aria-valuetext={`${step + 1}. adım, toplam 5 adım`}
              />
              <h2 tabIndex={-1} ref={heading}>
                {
                  [
                    "Nerede oynayacaksın?",
                    "Nasıl bir oyun havasındasın?",
                    "Kiminle oynayacaksın?",
                    "Ne kadar zamanın var?",
                    "Olmazsa olmazların neler?",
                  ][step]
                }
              </h2>
              <p>
                {
                  [
                    "Oynadığın platformları seç. Birden fazla seçebilirsin.",
                    "Bugün nasıl hissettiğine göre bir veya birkaç deneyim seç.",
                    "Tek başına bir macera mı, birlikte güzel bir oyun mu?",
                    "Ortalama ana hikaye süresine göre oyunları daralt.",
                    "Bu adım isteğe bağlı. Dilersen doğrudan önerilere geç.",
                  ][step]
                }
              </p>
            </header>
            {step === 0 ? (
              platforms
            ) : step === 1 ? (
              <div className="na-choices">
                {Object.entries(experiences).map(([v, [l, d]]) => (
                  <span key={v}>
                    {choice(
                      l,
                      p.moods.includes(v),
                      () => toggle("moods", v),
                      d,
                      moodIcons[v],
                    )}
                  </span>
                ))}
                {choice(
                  "Fark etmez",
                  !p.moods.length,
                  () => update("moods", []),
                  undefined,
                  <GlobeIcon {...iconProps} />,
                )}
              </div>
            ) : step === 2 ? (
              <>
                <div className="na-choices">
                  {Object.entries(modes).map(([v, l]) => (
                    <span key={v}>
                      {choice(
                        l,
                        p.mode === v,
                        () => update("mode", v),
                        undefined,
                        v === "Single player" ? (
                          <UserIcon {...iconProps} />
                        ) : (
                          <GamepadIcon {...iconProps} />
                        ),
                      )}
                    </span>
                  ))}
                  {choice(
                    "Fark etmez",
                    !p.mode,
                    () => update("mode", ""),
                    undefined,
                    <GlobeIcon {...iconProps} />,
                  )}
                </div>
                <p className="na-note">
                  Yerel/çevrimiçi destek ve oyuncu sayısı için oyun profilindeki
                  ayrıntıları kontrol et.
                </p>
              </>
            ) : step === 3 ? (
              <>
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
                        <ClockIcon {...iconProps} />,
                      )}
                    </span>
                  ))}
                  {choice(
                    "Fark etmez",
                    !p.duration,
                    () => update("duration", ""),
                    "Süre benim için önemli değil",
                    <GlobeIcon {...iconProps} />,
                  )}
                </div>
                <p className="na-note">
                  Bu süreler tek oturum için değil, ana hikayenin tamamı
                  içindir.
                </p>
              </>
            ) : (
              extras
            )}
            <footer
              className="na-footer"
              data-first-step={step === 0 || undefined}
            >
              {step > 0 && (
                <Button
                  variant="outline"
                  disabled={busy}
                  onClick={() => go(step - 1)}
                >
                  <LeftIcon {...iconProps} />
                  Geri
                </Button>
              )}
              <span>
                {step === 4
                  ? "Oyununu keşfetmeye hazırsın."
                  : "Seçimlerini daha sonra değiştirebilirsin."}
              </span>
              <Button
                disabled={!ready || busy}
                onClick={() => (step === 4 ? suggest() : go(step + 1))}
              >
                {busy
                  ? "Oyunlar seçiliyor…"
                  : step === 4
                    ? "Oyunları öner"
                    : "Devam"}
                <RightIcon {...iconProps} />
              </Button>
            </footer>
          </>
        ) : mode === "similar" ? (
          <>
            <header className="na-question">
              <h2 tabIndex={-1} ref={heading}>
                Sevdiğin oyundan yola çık.
              </h2>
              <p>
                Bir oyun seç, onda en çok sevdiğin özelliklere göre yenilerini
                bul.
              </p>
            </header>
            <div className="na-search-row">
              <div className="na-search">
                {searchBusy ? <span className="na-search-spinner" role="status" aria-label="Oyunlar aranıyor" /> : <SearchIcon {...iconProps} />}
                <Input
                  aria-label="Oyun ara"
                  aria-busy={searchBusy}
                  className="pl-9 pr-9"
                  ref={searchInput}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Oyun ara… Örneğin GTA, Elden Ring"
                  autoComplete="off"
                />
                {query && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    className="absolute right-1.5 top-1.5"
                    aria-label="Aramayı temizle"
                    onClick={() => {
                      setQuery("");
                      setMatches([]);
                      setError("");
                      searchInput.current?.focus();
                    }}
                  >
                    <ClearIcon {...iconProps} />
                  </Button>
                )}
              </div>
              {filters}
            </div>
            <ul className="na-search-results">
              {matches.map((g) => (
                <li key={g.id}>
                  <Button
                    variant="ghost"
                    size="wrap"
                    className="justify-start gap-3 rounded-md px-0 py-3 has-[>svg]:px-0"
                    onClick={() => selectGame(g)}
                  >
                    <span className="na-search-cover">
                      {g.image ? (
                        <img src={g.image} width="42" height="56" alt="" />
                      ) : (
                        <GamepadIcon {...iconProps} />
                      )}
                    </span>
                    <span className="na-search-copy">
                      <strong>{g.name}</strong>
                      <small>
                        {(g.genres || g.traits?.filter((v) => genres[v]) || [])
                          .slice(0, 2)
                          .map((v) => genres[v] || v)
                          .join(" · ")}
                      </small>
                    </span>
                    <ChevronIcon {...iconProps} />
                  </Button>
                </li>
              ))}
            </ul>
            {p.seed > 0 && (
              <section className="na-seed">
                <div className="rc-games">
                  <article>
                    {seed?.image && (
                      <span className="gd-cover rc-cover">
                        <img src={seed.image} alt="" width="96" height="128" />
                      </span>
                    )}
                    <div className="rc-info">
                      <span className="sidebar-eyebrow">SEÇTİĞİN OYUN</span>
                      <h3>{seed?.name || "Oyun profilinden seçtiğin oyun"}</h3>
                      <p>Bu oyunda en çok neyi sevdin?</p>
                    </div>
                  </article>
                </div>
                <div className="na-traits">
                  {seed?.traits.map((t) => (
                    <Button
                      key={t}
                      variant={p.traits.includes(t) ? "secondary" : "outline"}
                      aria-pressed={p.traits.includes(t)}
                      onClick={() => toggle("traits", t)}
                    >
                      {p.traits.includes(t) && (
                        <IconCheckOutline12 {...iconProps} />
                      )}{" "}
                      {genres[t] || themes[t] || t}
                    </Button>
                  ))}
                  <Button
                    variant={!p.traits.length ? "secondary" : "outline"}
                    aria-pressed={!p.traits.length}
                    onClick={() => update("traits", [])}
                  >
                    Genel olarak her şeyini
                  </Button>
                </div>
                <div className="na-footer">
                  <Button disabled={busy} onClick={() => suggest()}>
                    Benzer oyunları bul
                    <RightIcon {...iconProps} />
                  </Button>
                </div>
              </section>
            )}
          </>
        ) : (
          <>
            <header className="na-question">
              <h2 tabIndex={-1} ref={heading}>
                Sıradaki oyununu şansa bırak.
              </h2>
              <p>Platformunu seç, sana farklı bir oyun bulalım.</p>
            </header>
            {platforms}
            <div className="rc-filter-body na-surprise-filters">
              <label>
                <input
                  type="checkbox"
                  checked={p.free}
                  onChange={() => update("free", !p.free)}
                />
                Yalnızca ücretsiz oyunlar
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={p.languages.includes("Interface")}
                  onChange={() => toggle("languages", "Interface")}
                />
                Türkçe arayüz
              </label>
            </div>
            <footer className="na-footer">
              {filters}
              <Button disabled={!ready || busy} onClick={() => suggest()}>
                <BoltIcon {...iconProps} />
                {busy ? "Oyun seçiliyor…" : "Bir oyun seç"}
              </Button>
            </footer>
          </>
        )}
      </section>
    </div>
  );
}
