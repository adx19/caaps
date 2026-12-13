import type { MetadataRoute } from "next";
import { siteUrl } from "../lib/site.ts";

// Nothing is blocked here; private pages send a noindex header instead (next.config.ts).
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: "*", allow: "/" }, sitemap: `${siteUrl()}/sitemap.xml` };
}
