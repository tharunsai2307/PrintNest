import { useState } from 'react';
import { Crosshair, MapPin, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

interface LocationPickerProps {
  latitude: number | null;
  longitude: number | null;
  addressQuery: string;
  onChange: (lat: number | null, lng: number | null) => void;
}

export function LocationPicker({
  latitude,
  longitude,
  addressQuery,
  onChange,
}: LocationPickerProps) {
  const [locating, setLocating] = useState(false);
  const [geoError, setGeoError] = useState<string | null>(null);

  function handleUseCurrentLocation() {
    if (!navigator.geolocation) {
      setGeoError('Geolocation is not supported by your browser.');
      return;
    }
    setLocating(true);
    setGeoError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        onChange(
          Number(pos.coords.latitude.toFixed(6)),
          Number(pos.coords.longitude.toFixed(6))
        );
        setLocating(false);
      },
      (err) => {
        setGeoError(err.message || 'Unable to retrieve your location.');
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }

  async function handleLookupAddress() {
    if (!addressQuery.trim()) {
      setGeoError('Enter your shop address, city, and PIN code first.');
      return;
    }
    setLocating(true);
    setGeoError(null);
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(
          addressQuery
        )}`
      );
      const data = (await res.json()) as Array<{ lat: string; lon: string }>;
      if (data.length > 0) {
        onChange(Number(Number(data[0].lat).toFixed(6)), Number(Number(data[0].lon).toFixed(6)));
      } else {
        setGeoError('Could not locate that address on the map. Please enter coordinates manually.');
      }
    } catch {
      setGeoError('Map lookup failed. Please enter latitude and longitude manually.');
    } finally {
      setLocating(false);
    }
  }

  const hasCoords = latitude !== null && longitude !== null;
  const bbox = hasCoords
    ? `${longitude - 0.006}%2C${latitude - 0.004}%2C${longitude + 0.006}%2C${latitude + 0.004}`
    : '';

  return (
    <div className="space-y-3 rounded-lg border bg-background/50 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-medium text-foreground">
          <MapPin className="h-4 w-4 text-primary" />
          Shop Location Coordinates
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void handleLookupAddress()}
            disabled={locating}
          >
            <Search className="h-3.5 w-3.5" />
            Find from Address
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleUseCurrentLocation}
            disabled={locating}
          >
            <Crosshair className="h-3.5 w-3.5" />
            Use Current Location
          </Button>
        </div>
      </div>

      {geoError ? <p className="text-xs text-amber-700">{geoError}</p> : null}

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <Label htmlFor="latitude">Latitude</Label>
          <Input
            id="latitude"
            type="number"
            step="0.000001"
            placeholder="e.g. 12.971599"
            value={latitude ?? ''}
            onChange={(e) => {
              const val = e.target.value === '' ? null : Number(e.target.value);
              onChange(val, longitude);
            }}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="longitude">Longitude</Label>
          <Input
            id="longitude"
            type="number"
            step="0.000001"
            placeholder="e.g. 77.594563"
            value={longitude ?? ''}
            onChange={(e) => {
              const val = e.target.value === '' ? null : Number(e.target.value);
              onChange(latitude, val);
            }}
          />
        </div>
      </div>

      {hasCoords ? (
        <div className="overflow-hidden rounded-md border bg-card">
          <iframe
            title="Shop location map preview"
            className="h-48 w-full border-0"
            loading="lazy"
            src={`https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${latitude}%2C${longitude}`}
          />
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">
          Use &ldquo;Find from Address&rdquo;, &ldquo;Use Current Location&rdquo;, or enter
          latitude and longitude manually to preview your shop pin.
        </p>
      )}
    </div>
  );
}
