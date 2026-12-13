import type { MetadataRoute } from "next";
import { siteUrl } from "../lib/site.ts";

export default function sitemap(): MetadataRoute.Sitemap {
  const base = siteUrl();
  return ["", "/papers", "/papers/P1", "/papers/P2", "/papers/P3", "/privacy"].map((path) => ({
    url: `${base}${path}`,
  }));
}
