import * as React from "react";
import { TileLayer } from "react-leaflet";

interface TileSource {
  url: string;
  attribution: string;
}

const TILE_SOURCES: readonly TileSource[] = [
  {
    url: "https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png",
    attribution:
      '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>',
  },
  {
    url: "https://{s}.tile.openstreetmap.fr/hot/{z}/{x}/{y}.png",
    attribution:
      '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  },
];

/**
 * TileLayer with automatic fallback to secondary tile CDN when a provider fails or blocks tiles.
 */
export function ResilientTileLayer() {
  const [sourceIndex, setSourceIndex] = React.useState(0);
  const currentSource = TILE_SOURCES[sourceIndex];

  const handleTileError = React.useCallback(() => {
    setSourceIndex((prev) =>
      prev + 1 < TILE_SOURCES.length ? prev + 1 : prev,
    );
  }, []);

  return (
    <TileLayer
      key={currentSource.url}
      attribution={currentSource.attribution}
      url={currentSource.url}
      eventHandlers={{
        tileerror: handleTileError,
      }}
    />
  );
}
