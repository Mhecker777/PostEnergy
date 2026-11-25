import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { MapContainer, Marker, TileLayer, useMapEvents } from "react-leaflet";

interface MiniLocationPickerProps {
  lat: number;
  lon: number;
  onChange: (lat: number, lon: number) => void;
}

const PICKER_ICON = L.divIcon({
  className: "ops-div-icon",
  iconSize: [24, 24],
  iconAnchor: [12, 12],
  html: '<div class="ops-marker-wrap"><span class="ops-marker-dot" style="background-color:#1D4ED8"></span></div>',
});

function ClickHandler({
  onChange,
}: {
  onChange: (lat: number, lon: number) => void;
}) {
  useMapEvents({
    click(event) {
      onChange(
        Number(event.latlng.lat.toFixed(6)),
        Number(event.latlng.lng.toFixed(6)),
      );
    },
  });
  return null;
}

export function MiniLocationPicker({
  lat,
  lon,
  onChange,
}: MiniLocationPickerProps) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-xs text-slate-600">
        <span>Кликните по карте для выбора координат ОПС</span>
        <span className="font-mono tabular-nums text-slate-900">
          {lat.toFixed(5)}, {lon.toFixed(5)}
        </span>
      </div>
      <div className="h-52 w-full overflow-hidden rounded-lg border border-slate-200">
        <MapContainer
          center={[lat, lon]}
          zoom={10}
          className="h-full w-full"
          scrollWheelZoom
        >
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          />
          <ClickHandler onChange={onChange} />
          <Marker position={[lat, lon]} icon={PICKER_ICON} />
        </MapContainer>
      </div>
    </div>
  );
}
