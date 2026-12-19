import type { APIRoute } from "astro";
import { db } from "../../lib/db.mjs";
import { recommendationById, recommendationsFor } from "../../lib/games/recommendation-catalog.mjs";
import { searchRecommendations } from "../../lib/games/recommendation-search.mjs";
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
  if (url.searchParams.has("q")) return respond({ games: searchRecommendations(db, url.searchParams.get("q") || "") });
  if (url.searchParams.has("id"))
    return respond({ game: recommendationById(db,Number(url.searchParams.get("id"))) });
  let p;
  try {
    p = JSON.parse(url.searchParams.get("p") || "{}");
    if (!p || typeof p !== "object" || Array.isArray(p))
      return respond({ error: "Geçersiz tercihler" }, 400);
  } catch {
    return respond({ error: "Tercihler okunamadı." }, 400);
  }
  return respond(recommendationsFor(db,p,{surprise:url.searchParams.get("mode")==="surprise"}));
};
