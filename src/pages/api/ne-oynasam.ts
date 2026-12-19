import type { APIRoute } from "astro";
import { gameReader } from "../../lib/games/read-client.mjs";
const respond = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex",
    },
  });
export const GET: APIRoute = ({ url, request }) => {
  if (url.search.length > 20000)
    return respond({ error: "Çok fazla tercih gönderildi." }, 400);
  const read = async (op:string,input:unknown) => {
    try { return respond(await gameReader.read(op,input,request.signal)); }
    catch {
      const response=respond({error:"Öneriler şu anda hazırlanıyor. Birkaç saniye sonra tekrar dene."},503);
      response.headers.set('Retry-After','3');
      return response;
    }
  };
  if (url.searchParams.has("q")) return read('search',(url.searchParams.get("q")||'').slice(0,160));
  if (url.searchParams.has("id"))
    return read('id',Number(url.searchParams.get("id")));
  let p;
  try {
    p = JSON.parse(url.searchParams.get("p") || "{}");
    if (!p || typeof p !== "object" || Array.isArray(p))
      return respond({ error: "Geçersiz tercihler" }, 400);
  } catch {
    return respond({ error: "Tercihler okunamadı." }, 400);
  }
  return read('recommend',{preferences:p,surprise:url.searchParams.get("mode")==="surprise"});
};
