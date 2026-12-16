import type { APIRoute } from "astro";
import { db } from "../../lib/db.mjs";
import { recommendationCatalog } from "../../lib/games/recommendation-catalog.mjs";
import { recommend } from "../../lib/games/recommendations.mjs";
const respond = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex",
    },
  });
export const GET: APIRoute = ({ url }) => {
  if (url.search.length > 20000)
    return respond({ error: "Çok fazla tercih gönderildi." }, 400);
  const catalog = recommendationCatalog(db);
  if (url.searchParams.has("id")) {
    const g = catalog.find((g) => g.id === Number(url.searchParams.get("id")));
    return respond({
      game: g
        ? { id: g.id, name: g.name, image: g.image, traits: g.traits }
        : null,
    });
  }
  if (url.searchParams.has("q")) {
    const q = (url.searchParams.get("q") || "").trim().toLocaleLowerCase("tr");
    return respond({
      games:
        q.length < 2
          ? []
          : catalog
              .filter(
                (g) =>
                  g.name.toLocaleLowerCase("tr").includes(q) ||
                  g.name
                    .split(/\s+/)
                    .map((w: string) => w[0])
                    .join("")
                    .toLocaleLowerCase("tr")
                    .startsWith(q.replaceAll(" ", "")),
              )
              .slice(0, 10)
              .map(({ id, name, image, traits }) => ({
                id,
                name,
                image,
                traits,
              })),
    });
  }
  try {
    const p = JSON.parse(url.searchParams.get("p") || "{}");
    if (!p || typeof p !== "object" || Array.isArray(p))
      return respond({ error: "Geçersiz tercihler" }, 400);
    return respond({
      games: recommend(catalog, p, {
        surprise: url.searchParams.get("mode") === "surprise",
      }),
      upcoming: recommend(catalog, p, { upcoming: true, limit: 3 }),
    });
  } catch {
    return respond({ error: "Tercihler okunamadı." }, 400);
  }
};
