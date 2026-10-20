import { sitemapSection } from '../lib/sitemap.mjs';

export const GET = ({ params }) => sitemapSection(params.section);
