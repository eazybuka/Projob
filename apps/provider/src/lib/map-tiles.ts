// Street map tiles for every map in the app. Carto's free tiles now carry an "API KEY REQUIRED"
// watermark, so maps use MapTiler (your decision, 18 Nov) when VITE_MAPTILER_KEY is set, and
// OpenStreetMap's standard tiles otherwise (local development, or until the key is added).
const MAPTILER_KEY = (import.meta.env.VITE_MAPTILER_KEY as string | undefined)?.trim();

export const STREET_TILES = MAPTILER_KEY
    ? {
          url: `https://api.maptiler.com/maps/streets-v2/256/{z}/{x}/{y}.png?key=${MAPTILER_KEY}`,
          attribution: '&copy; <a href="https://www.maptiler.com/copyright/">MapTiler</a> &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
      }
    : {
          url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
          attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
      };
