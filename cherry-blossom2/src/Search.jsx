import { useState, useMemo } from 'react';
import maplibregl from 'maplibre-gl';
import Fuse from 'fuse.js';
import './Search.css';

function getPolygonCenter(coordinates) {
  const points = coordinates[0].slice(0, -1);
  let totalLng = 0;
  let totalLat = 0;

  points.forEach(([lng, lat]) => {
    totalLng += lng;
    totalLat += lat;
  });

  return [totalLng / points.length, totalLat / points.length];
}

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

const MultiAttributeSearch = ({ map, geoJsonData, stallsByNumber }) => {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);

  const searchIndex = useMemo(() => {
    return geoJsonData.features.map((feature) => {
      const stall = String(feature.properties.stall);
      const metadata = stallsByNumber[stall] || {};
      return {
        stall,
        business: metadata.business || '',
        description: metadata.description || '',
        geometry: feature.geometry,
        center: getPolygonCenter(feature.geometry.coordinates)
      };
    });
  }, [geoJsonData, stallsByNumber]);

  const fuse = useMemo(
    () =>
      new Fuse(searchIndex, {
        ignoreLocation: true,
        keys: ['business', 'description'],
        threshold: 0.3
      }),
    [searchIndex]
  );

  const handleSearch = (e) => {
    const val = e.target.value;
    setQuery(val);

    if (val.trim() === '') {
      setResults([]);
      return;
    }

    const searchResults = fuse.search(val);
    setResults(searchResults.map((result) => result.item));
  };

  const handleSelectResult = (item) => {
    setQuery(item.business || item.stall);
    setResults([]);

    if (!map) return;

    const bounds = getFeatureBounds(item);
    map.fitBounds(bounds, {
      padding: 40,
      maxZoom: 20,
      duration: 1000
    });

    new maplibregl.Popup({ closeButton: true, closeOnClick: true })
      .setLngLat(item.center)
      .setHTML(`
        <div>
          <strong>Stall ${item.stall}</strong>
          <div>${item.business || ''}</div>
          ${item.description ? `<div style="white-space: pre-line; font-size: smaller;">${item.description}</div>` : ''}
        </div>
      `)
      .addTo(map);
  };

  return (
    <div
      className="multi-attribute-search"
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
    >
      <input type="text" value={query} onChange={handleSearch} placeholder="Search name ..." />
      {results.length > 0 && (
        <ul>
          {results.map((item) => (
            <li key={item.stall} onClick={() => handleSelectResult(item)}>
              <strong>{item.stall} - {item.business}</strong>
              <br />
              <span className="item-description">{item.description}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

export default MultiAttributeSearch;
