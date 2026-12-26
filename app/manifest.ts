import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Ruang Laura",
    short_name: "Laura",
    description: "Just admit it, you're lonely, don't you?",
    start_url: "/",
    display: "standalone",
    background_color: "#0b0918",
    theme_color: "#0b0918",
    icons: [
      {
        src: "/laura-icon-192.png",
        sizes: "192x192",
        type: "image/png",
      },
      {
        src: "/laura-icon-512.png",
        sizes: "512x512",
        type: "image/png",
      },
    ],
  };
}
