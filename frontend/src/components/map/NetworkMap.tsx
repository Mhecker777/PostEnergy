import * as React from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import {
  Circle,
  MapContainer,
  Marker,
  Popup,
  TileLayer,
  ZoomControl,
  useMap,
} from "react-leaflet";

import { OfficePopup } from "@/components/map/OfficePopup";
import {
  NETWORK_DEFAULT_VIEW,
  computeMedianCostPerM2,
  getMarkerVisual,
  type MapColorMode,
} from "@/lib/mapUtils";
import type { MapOfficePoint } from "@/types/map";

interface TargetView {
  center: [number, number];
  zoom: number;
}

interface NetworkMapProps {
  offices: MapOfficePoint[];
  colorMode: MapColorMode;
  highlightZones: boolean;
  targetView: TargetView;
  onSelectOffice: (point: MapOfficePoint) => void;
  onOpenOffice: (officeId: number) => void;
  onAnalyzeWithAI: (point: MapOfficePoint) => void;
}

function MapFlyController({ targetView }: { targetView: TargetView }) {
  const map = useMap();
  const prevKeyRef = React.useRef<string>("");

  React.useEffect(() => {
    const key = `${targetView.center[0]}:${targetView.center[1]}:${targetView.zoom}`;
    if (prevKeyRef.current === "") {
      prevKeyRef.current = key;
      map.setView(targetView.center, targetView.zoom);
      return;
    }
    if (prevKeyRef.current !== key) {
      prevKeyRef.current = key;
      map.flyTo(targetView.center, targetView.zoom, {
        duration: 0.9,
      });
    }
  }, [map, targetView]);

  return null;
}

function createOfficeDivIcon(hex: string, pulse: boolean): L.DivIcon {
  const pulseHtml = pulse ? '<span class="ops-marker-pulse"></span>' : "";
  return L.divIcon({
    className: "ops-div-icon",
    iconSize: [24, 24],
    iconAnchor: [12, 12],
    popupAnchor: [0, -12],
    html: `<div class="ops-marker-wrap">${pulseHtml}<span class="ops-marker-dot" style="background-color:${hex}"></span></div>`,
  });
}

export function NetworkMap({
  offices,
  colorMode,
  highlightZones,
  targetView,
  onSelectOffice,
  onOpenOffice,
  onAnalyzeWithAI,
}: NetworkMapProps) {
  const medianCostPerM2 = React.useMemo(
    () => computeMedianCostPerM2(offices),
    [offices],
  );

  return (
    <MapContainer
      center={NETWORK_DEFAULT_VIEW.center}
      zoom={NETWORK_DEFAULT_VIEW.zoom}
      zoomControl={false}
      className="ops-network-map z-0 h-full w-full"
      scrollWheelZoom
    >
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />

      <ZoomControl position="bottomright" />
      <MapFlyController targetView={targetView} />

      {highlightZones
        ? offices
            .filter((o) => o.status === "critical" || o.status === "warning")
            .map((point) => {
              const isCritical = point.status === "critical";
              const zoneColor = isCritical ? "#DC2626" : "#D97706";
              return (
                <Circle
                  key={`zone-${point.id}`}
                  center={[point.lat, point.lon]}
                  radius={isCritical ? 1800 : 1200}
                  pathOptions={{
                    color: zoneColor,
                    fillColor: zoneColor,
                    fillOpacity: isCritical ? 0.18 : 0.12,
                    weight: 1.5,
                    opacity: 0.55,
                  }}
                />
              );
            })
        : null}

      {offices.map((point) => {
        const visual = getMarkerVisual(point, colorMode, medianCostPerM2);
        const icon = createOfficeDivIcon(visual.hex, visual.pulse);
        return (
          <Marker
            key={point.id}
            position={[point.lat, point.lon]}
            icon={icon}
            eventHandlers={{
              click: () => onSelectOffice(point),
            }}
          >
            <Popup
              autoPanPaddingTopLeft={L.point(24, 128)}
              autoPanPaddingBottomRight={L.point(24, 48)}
            >
              <OfficePopup
                point={point}
                onOpenOffice={onOpenOffice}
                onAnalyzeWithAI={onAnalyzeWithAI}
              />
            </Popup>
          </Marker>
        );
      })}
    </MapContainer>
  );
}
