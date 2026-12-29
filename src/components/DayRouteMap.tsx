import { useEffect, useRef } from 'react';
import type { Map as LeafletMap } from 'leaflet';
import type { DayRoute } from '../types/trip';

interface DayRouteMapProps {
  dayId: string;
  route: DayRoute;
  activeTrackId?: string;
}

export function DayRouteMap({
  dayId,
  route,
  activeTrackId = 'all',
}: DayRouteMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || route.stops.length === 0) return;

    let cancelled = false;
    let map: LeafletMap | null = null;

    void import('leaflet').then((mod) => {
      if (cancelled || !containerRef.current) return;
      const L = mod.default;

      map = L.map(containerRef.current, {
        zoomControl: false,
        scrollWheelZoom: false,
        attributionControl: true,
      });

      map.attributionControl.setPrefix(false);

      // Keyless minimalist editorial canvas tinted warm ivory via .ivy-leaflet-container CSS
      L.tileLayer(
        'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}',
        {
          maxZoom: 16,
          attribution: 'Tiles &copy; Esri',
        }
      ).addTo(map);

      L.tileLayer(
        'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}',
        {
          maxZoom: 16,
          opacity: 0.92,
        }
      ).addTo(map);

      const hasMultiTracks = Boolean(route.tracks && route.tracks.length >= 2);
      const coords: [number, number][] = route.stops.map((s) => [s.lat, s.lng]);

      if (hasMultiTracks && route.tracks) {
        for (const track of route.tracks) {
          const trackCoords: [number, number][] = route.stops
            .filter((s) => !s.trackId || s.trackId === track.id)
            .map((s) => [s.lat, s.lng]);
          if (trackCoords.length < 2) continue;

          const isHighlighted = activeTrackId === 'all' || activeTrackId === track.id;

          L.polyline(trackCoords, {
            color: track.color,
            weight: isHighlighted ? 3 : 2,
            opacity: isHighlighted ? 0.92 : 0.18,
            dashArray: '6 6',
            lineCap: 'round',
            lineJoin: 'round',
          }).addTo(map);
        }
      } else if (coords.length > 1) {
        // Soft brass halo beneath the Ivy Green route line
        L.polyline(coords, {
          color: '#B39258',
          weight: 6,
          opacity: 0.32,
          lineCap: 'round',
          lineJoin: 'round',
        }).addTo(map);

        // Main Ivy Green route polyline (dashed for walking, solid for Tube)
        L.polyline(coords, {
          color: '#143B2B',
          weight: 2.75,
          opacity: 0.92,
          dashArray: route.mode === 'w' ? '6 7' : undefined,
          lineCap: 'round',
          lineJoin: 'round',
        }).addTo(map);
      }

      route.stops.forEach((stop, index) => {
        const pinText = stop.pinLabel || String(index + 1);
        const pinBg = stop.trackColor || '#143B2B';
        const isDimmed =
          hasMultiTracks &&
          activeTrackId !== 'all' &&
          Boolean(stop.trackId) &&
          stop.trackId !== activeTrackId;
        const pinBorder = stop.trackColor ? '#FAF8F4' : '#B39258';

        const icon = L.divIcon({
          className: 'ivy-map-pin-wrapper',
          html: `<div style="
            width: 26px;
            height: 26px;
            border-radius: 9999px;
            background: ${pinBg};
            border: 2px solid ${pinBorder};
            color: #FAF8F4;
            font-size: ${pinText.length > 1 ? '9.5px' : '11px'};
            font-weight: 600;
            opacity: ${isDimmed ? '0.24' : '1'};
            display: flex;
            align-items: center;
            justify-content: center;
            box-shadow: 0 3px 10px rgba(20, 59, 43, 0.26);
          ">${pinText}</div>`,
          iconSize: [26, 26],
          iconAnchor: [13, 13],
          popupAnchor: [0, -14],
        });

        const whoSuffix =
          stop.participants && stop.participants.length > 0
            ? `<div style="font-size:10.5px;color:#5F7067;margin-top:2px;">${stop.participants.join(', ')}</div>`
            : '';

        L.marker([stop.lat, stop.lng], { icon })
          .bindPopup(
            `<div style="font-size:12px;font-weight:500;color:#143B2B;">${pinText}. ${stop.label}${whoSuffix}</div>`,
            { closeButton: false }
          )
          .addTo(map!);
      });

      const visibleCoords =
        hasMultiTracks && activeTrackId !== 'all'
          ? route.stops
              .filter((s) => !s.trackId || s.trackId === activeTrackId)
              .map((s): [number, number] => [s.lat, s.lng])
          : coords;

      const fitCoords = visibleCoords.length > 0 ? visibleCoords : coords;
      if (fitCoords.length === 1) {
        map.setView(fitCoords[0], 14);
      } else {
        const bounds = L.latLngBounds(fitCoords);
        map.fitBounds(bounds, { padding: [36, 36], maxZoom: 15 });
      }
    });

    return () => {
      cancelled = true;
      if (map) {
        map.remove();
      }
    };
  }, [dayId, route, activeTrackId]);

  return (
    <div
      ref={containerRef}
      id={`journal-map-canvas-${dayId}`}
      aria-label="Carte de l'itinéraire de la journée"
      className="ivy-leaflet-container h-[250px] w-full"
    />
  );
}
