import * as React from "react";
import { TileLayer, useMap } from "react-leaflet";

const MAP_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors | Почта России';

const TILE_URLS: readonly string[] = [
  "https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png",
  "https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}",
];

/**
 * TileLayer with compliant attribution (without Leaflet flag prefix) and neutral CDN fallback.
 */
export function ResilientTileLayer() {
  const map = useMap();
  const [sourceIndex, setSourceIndex] = React.useState(0);
  const currentUrl = TILE_URLS[sourceIndex];

  React.useEffect(() => {
    map.attributionControl?.setPrefix(false);
  }, [map]);

  const handleTileError = React.useCallback(() => {
    setSourceIndex((prev) =>
      prev + 1 < TILE_URLS.length ? prev + 1 : prev,
    );
  }, []);

  return (
    <TileLayer
      key={currentUrl}
      attribution={MAP_ATTRIBUTION}
      url={currentUrl}
      eventHandlers={{
        tileerror: handleTileError,
      }}
    />
  );
}
