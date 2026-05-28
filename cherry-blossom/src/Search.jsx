import { useState, useEffect, useMemo, useRef  } from 'react';
import { useMap } from 'react-leaflet';
import L from 'leaflet'; // Import Leaflet to access DomEvent
import Fuse from 'fuse.js';
import './Search.css';

const MultiAttributeSearch = ({ geoJsonData, stallsByNumber, geoJsonLayerRef }) => {
  const map = useMap();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);

  // 1. Flatten and combine the data structures into a unified search index
  const searchIndex = useMemo(() => {
    return geoJsonData.features.map(feature => {
      const stall = feature.properties.stall;
      const metadata = stallsByNumber[stall] || {};
      
      console.log('Indexing stall:', stall, 'with metadata:', metadata);
      return {
        stall: stall,
        // Attributes from spatial data
        geometry: feature.geometry, 
        // Attributes from external structure
        business: metadata.business || '',
        description: metadata.description || ''
      };
    });
  }, [geoJsonData, stallsByNumber]);

  // 2. Initialize Fuse.js with keys weights from both structures
  const fuse = useMemo(() => {
    return new Fuse(searchIndex, {
      ignoreLocation: true, // The pattern can appear anywhere in the text
      keys: ['business', 'description'],
      threshold: 0.3, // Lower values mean stricter matching
    });
  }, [searchIndex]);

  // 3. Trigger search on input change
  const handleSearch = (e) => {
    const val = e.target.value;
    console.log('Search query:', val);
    setQuery(val);
    if (val.trim() === '') {
      setResults([]);
      return;
    }
    const searchResults = fuse.search(val);
    console.log('Search results:', searchResults);
    setResults(searchResults.map(r => r.item));
  };

  // 4. Zoom, Pan, and Trigger Popup on Selection
  const handleSelectResult = (item) => {
    setQuery(item.name);
    setResults([]);

    // Find the actual Leaflet layer instance via the React Ref using its unique ID
    if (geoJsonLayerRef.current) {
      const layers = geoJsonLayerRef.current.getLayers();
      const targetLayer = layers.find(layer => layer.feature.properties.stall === item.stall);

      if (targetLayer) {
        // Zoom/Pan handling
        if (targetLayer.getBounds) {
          map.fitBounds(targetLayer.getBounds(), { maxZoom: 20, animate: true, duration: 1.5 });
        } else if (targetLayer.getLatLng) {
          map.flyTo(targetLayer.getLatLng(), 20, { animate: true, duration: 1.5 });
        }

        // Open the layer's popup
        targetLayer.openPopup();
      }
    }
  };

  const searchContainerRef = useRef(null); // Create a reference to the container UI
  // Prevent map interaction when clicking/double-clicking inside this UI box
  useEffect(() => {
    if (searchContainerRef.current) {
      const container = searchContainerRef.current;
      
      // Explicitly stops click, dblclick, mousedown, and touchstart events from reaching the map underneath your search UI.
      L.DomEvent.disableClickPropagation(container);
      //Prevents mousewheel zooming on the map when scrolling through long dropdown search result lists.
      L.DomEvent.disableScrollPropagation(container);
    }
  }, []);

  return (
    <div 
        ref={searchContainerRef}
        className="multi-attribute-search">
      <input
        type="text"
        value={query}
        onChange={handleSearch}
        placeholder="Search name ..."
      />
      {results.length > 0 && (
        <ul>
          {results.map(item => (
            <li
              key={item.id}
              onClick={() => handleSelectResult(item)}
            >
              <strong>{item.stall} - {item.business}</strong> <br/>
              <span className="item-description">{item.description}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

export default MultiAttributeSearch;