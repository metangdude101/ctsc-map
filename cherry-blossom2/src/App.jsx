import { useEffect, useMemo, useRef, useState } from 'react';
import { Map, GeolocateControl, NavigationControl, Popup } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';

import './App.css';
import parkData from './vendors2.json';
import parkBoundary from './boundary.json';
import stallsData from './stalls.json';
import imageData from './images.json';
import MultiAttributeSearch from './Search.jsx';
import { custom3dLayer } from './Three.jsx';

// Convert stalls JSON into a lookup table keyed by stall number.
const stallsByNumber = Object.fromEntries(
  stallsData.map((stall) => [String(stall.stall), stall])
);

// Convert images JSON into a lookup table keyed by stall number.
const imagesByStall = Object.fromEntries(
  imageData.map((img) => [img.stall, img.url])
);

// Initial map center point inside the park.
export const parkCenter = [-122.044537, 37.324656];

// Bounding box for the park area, used to constrain the map.
export const parkBounds = [
  [-122.0460203, 37.3230159],
  [-122.0415342, 37.3267599]
];

// A polygon ring that covers the whole world, used for mask geometry.
const WORLD_RING = [
  [-180, 90],
  [180, 90],
  [180, -90],
  [-180, -90],
  [-180, 90]
];

// Find the boundary feature in the park boundary GeoJSON.
const boundaryCoords1 = parkBoundary.features.find(
  (feature) => feature.properties.stall === 'boundary'
).geometry.coordinates[0];

// Compute the approximate center of a polygon by averaging its coordinates.
function getPolygonCenter(coordinates) {
  const points = coordinates[0].slice(0, -1); // drop duplicate closing coordinate
  let totalLng = 0;
  let totalLat = 0;

  points.forEach(([lng, lat]) => {
    totalLng += lng;
    totalLat += lat;
  });

  return [totalLng / points.length, totalLat / points.length];
}

// Calculate the bounding box for a single polygon feature.
function getFeatureBounds(feature) {
  const coords = feature.geometry.coordinates[0];
  let minLng = Infinity;
  let minLat = Infinity;
  let maxLng = -Infinity;
  let maxLat = -Infinity;

  coords.forEach(([lng, lat]) => {
    minLng = Math.min(minLng, lng);
    maxLng = Math.max(maxLng, lng);
    minLat = Math.min(minLat, lat);
    maxLat = Math.max(maxLat, lat);
  });

  return [
    [minLng, minLat],
    [maxLng, maxLat]
  ];
}


/*
// Estimate stall height based on the polygon size, with limits for readability.
function getStallHeight(feature) {
  const [[minLng, minLat], [maxLng, maxLat]] = getFeatureBounds(feature);
  const dx = maxLng - minLng;
  const dy = maxLat - minLat;
  const Size = Math.sqrt(dx * dx + dy * dy);
  return Math.max(10, Math.min(24, Size * 2000));
}
*/

// Build a GeoJSON feature collection enriched with metadata and image info.
export const parkGeoJson = {
  type: 'FeatureCollection',
  features: parkData.features.map((feature) => {
    const stall = String(feature.properties.stall);
    const metadata = stallsByNumber[stall] || {};

    return {
      ...feature,
      properties: {
        ...feature.properties,
        hasImage: Boolean(imagesByStall[stall]),
        business: metadata.business || '',
        description: metadata.description || '',
        //stallHeight: getStallHeight(feature),
      }
    };
  })
};

// Generate label points for stalls that do not have an image overlay.
const labelPoints = {
  type: 'FeatureCollection',
  features: parkGeoJson.features
    .filter((feature) => !feature.properties.hasImage)
    .map((feature) => ({
      type: 'Feature',
      geometry: {
        type: 'Point',
        coordinates: getPolygonCenter(feature.geometry.coordinates)
      },
      properties: {
        stall: String(feature.properties.stall),
        business: feature.properties.business,
        description: feature.properties.description,
        bearing: feature.properties.bearing,
      }
    }))
};

// Mask geometry to darken the area outside the park boundary.
const maskGeoJson = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      geometry: {
        type: 'Polygon',
        coordinates: [WORLD_RING, boundaryCoords1]
      },
      properties: {}
    }
  ]
};

function App() {
  const mapContainerRef = useRef(null);
  //const mapRef = useRef(null); // kept for future reference if needed
  const [map, setMap] = useState(null);

  useEffect(() => {
    if (!mapContainerRef.current) return;

    console.log('Creating map instance...');
    const padding = 0.0012;
    const mapInstance = new Map({
      container: mapContainerRef.current,
      style: 'https://tiles.openfreemap.org/styles/liberty',
      center: parkCenter,
      zoom: 18,
      pitch: 45, // Tilt the camera to see 3D effect
      bearing: -17, // Rotate the camera slightly
      minZoom: 16,
      maxZoom: 22,
      maxBounds: [
        [parkBounds[0][0] - padding, parkBounds[0][1] - padding],
        [parkBounds[1][0] + padding, parkBounds[1][1] + padding]
      ],
      canvasContextAttributes: {antialias: true} // create the gl context with MSAA antialiasing, so custom three.js layers are antialiased

    });

    // Provide an empty image for missing style icons so the map does not fail.
    mapInstance.on('styleimagemissing', (e) => {
      const transparentPixel = new Uint8Array([0, 0, 0, 0]);
      mapInstance.addImage(e.id, { width: 1, height: 1, data: transparentPixel });
    });

    // Add common map controls for navigation and geolocation.
    mapInstance.addControl(new NavigationControl({ visualizePitch: false }), 'top-right');
    mapInstance.addControl(
      new GeolocateControl({
        positionOptions: { enableHighAccuracy: true },
        trackUserLocation: true,
        showUserHeading: true,
        showAccuracyCircle: true
      }),
      'top-left'
    );

    console.log('Map instance created, waiting for load event...', mapInstance);
    mapInstance.on('load', () => {
      console.log('Map loaded, adding sources and layers...');

      // Add the main park stalls dataset.
      mapInstance.addSource('park-data', {
        type: 'geojson',
        data: parkGeoJson
      });

      // Invisible fill layer used for hit-testing and interactions.
      mapInstance.addLayer({
        id: 'stall-fill',
        type: 'fill',
        source: 'park-data',
        paint: {
          'fill-color': 'rgba(0,0,0,0)',
          'fill-opacity': 0
        }
      });

      /*
      // Extruded stalls layer for 3D effect.
      mapInstance.addLayer({
        id: 'stall-extrusion',
        type: 'fill-extrusion',
        source: 'park-data',
        paint: {
          'fill-extrusion-color': [
            'case',
            ['boolean', ['get', 'hasImage'], false],
            'rgba(255,165,0,0.85)',
            'orange'
          ],
          'fill-extrusion-height': 2,
          'fill-extrusion-base': 0,
          'fill-extrusion-opacity': 0.5,
          'fill-extrusion-vertical-gradient': true
        }
      });
      */

      mapInstance.addLayer({
        id: 'stall-fill1',
        type: 'fill',
        source: 'park-data',
        paint: {
          'fill-color': [
            'case',
            ['boolean', ['get', 'hasImage'], false],
            'rgba(255,165,0,0.85)',
            'orange'
          ],
        }
      });

      // Outline the stalls so boundaries are visible.
      mapInstance.addLayer({
        id: 'stall-outline',
        type: 'line',
        source: 'park-data',
        paint: {
          'line-color': [
            'case',
            ['boolean', ['get', 'hasImage'], false],
            'rgba(0,0,0,0)',
            'white'
          ],
          'line-width': 2
        }
      });

      // Add label points for non-image stalls.
      mapInstance.addSource('stall-labels', {
        type: 'geojson',
        data: labelPoints
      });

      // Add text labels that show stall number and business name, with zoom-based styling.
      mapInstance.addLayer({
        id: 'stall-labels',
        type: 'symbol',
        source: 'stall-labels',
        layout: {
          'text-field': [
            'step',
            ['zoom'],
            ['get', 'stall'],
            21,
            ['concat', ['get', 'stall'], ' ', ['get', 'business']]
          ],
          'text-size': [
            'interpolate', 
            ['linear'], ['zoom'], 
            17, 8,  // At zoom 17 and below, show just the stall number at size 10
            19.5, 12,  // At zoom 19.5 and below, show just the stall number at size 12
            21.5, 16  // At zoom 21.5 and above, show "Stall X Business" at size 14
          ],
          'text-anchor': 'center',
          'text-allow-overlap': true,
          'symbol-placement': 'point', 
          'text-rotate': ['get', 'bearing'], // Reads the calculated angle
             // Gives error about missing font, unless we explictly set it to something that exist
          'text-font': ['Noto Sans Regular'] ,

        
          'text-pitch-alignment': 'map',    // Flattens text onto the earth's surface
          'text-rotation-alignment': 'map', // Locks rotation to the compass direction
      
          'text-keep-upright': false,       // Prevents the map from automatically flipping 

          //'text-translate-anchor': 'map',
          //'text-elevation-reference': 'sea', 
          //'text-height-offset': 2, 
        },
        paint: {
          'text-color': '#333',
          //'text-halo-color': '#fff',
          //'text-halo-width': 1
        }
      });

      mapInstance.addSource('mask', {
        type: 'geojson',
        data: maskGeoJson
      });

      // Layer to darken the area outside the park boundary.
      mapInstance.addLayer(
        {
          id: 'mask-fill',
          type: 'fill',
          source: 'mask',
          paint: {
            'fill-color': 'black',
            'fill-opacity': 0.5
          }
        },
        'stall-fill'
      );

      parkGeoJson.features
        .filter((feature) => feature.properties.hasImage)
        .forEach((feature) => {
          const stall = String(feature.properties.stall);
          const bounds = getFeatureBounds(feature);
          const imageUrl = new URL(`./assets/${imagesByStall[stall]}`, import.meta.url).href;

          mapInstance.addSource(`image-source-${stall}`, {
            type: 'image',
            url: imageUrl,
            coordinates: [
              [bounds[0][0], bounds[1][1]],
              [bounds[1][0], bounds[1][1]],
              [bounds[1][0], bounds[0][1]],
              [bounds[0][0], bounds[0][1]]
            ]
          });

          mapInstance.addLayer({
            id: `image-layer-${stall}`,
            type: 'raster',
            source: `image-source-${stall}`,
            paint: {
              'raster-opacity': 1
            }
          });
        });

      const popup = new Popup({ closeButton: true, closeOnClick: false });

      const showStallPopup = (feature, lngLat) => {
        const stall = String(feature.properties.stall);
        const entry = stallsByNumber[stall] || {};
        const description = entry.description
          ? `<div style="white-space: pre-line; font-size: smaller;">${entry.description}</div>`
          : '';

        popup
          .setLngLat(lngLat)
          .setHTML(`<div><strong>Stall ${stall}</strong><div>${entry.business || ''}</div>${description}</div>`)
          .addTo(mapInstance);
      };

      mapInstance.on('click', 'stall-fill', (e) => {
        if (!e.features?.length) return;
        showStallPopup(e.features[0], e.lngLat);
      });

      mapInstance.on('touchend', 'stall-fill', (e) => {
        if (!e.features?.length) return;
        showStallPopup(e.features[0], e.lngLat);
      });

      mapInstance.on('mousemove', 'stall-fill', (e) => {
        if (!e.features?.length) return;
        showStallPopup(e.features[0], e.lngLat);
      });

      mapInstance.on('click', (e) => {
        const features = mapInstance.queryRenderedFeatures(e.point, { layers: ['stall-fill'] });
        if (!features.length) {
          popup.remove();
        }
      });

      mapInstance.on('mouseenter', 'stall-fill', () => {
        mapInstance.getCanvas().style.cursor = 'pointer';
      });

      mapInstance.on('mouseleave', 'stall-fill', () => {
        mapInstance.getCanvas().style.cursor = '';
        popup.remove();
      });

      mapInstance.addLayer(custom3dLayer);

    });
      
  
    //mapRef.current = mapInstance;
    setMap(mapInstance);
    
    return () => {
      mapInstance.remove();
    };
  }, []);

  return (
    <div className="map-container">
      <div ref={mapContainerRef} className="map-root" />
      <MultiAttributeSearch map={map} geoJsonData={parkGeoJson} stallsByNumber={stallsByNumber} />
    </div>
  );
}

export default App;
