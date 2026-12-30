import type { MetadataRoute } from "next";

/** Makes ENQOR installable: "Add to Home Screen" gives it its own icon and window. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/leads",
    name: "ENQOR",
    short_name: "ENQOR",
    description: "Missed calls and leads, answered.",
    start_url: "/leads",
    scope: "/",
    display: "standalone",
    background_color: "#fcfaf5",
    theme_color: "#fcfaf5",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
