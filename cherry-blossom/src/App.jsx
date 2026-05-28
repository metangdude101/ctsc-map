import { useState, useEffect, useRef , forwardRef } from 'react';

import L from 'leaflet';
import { GeoJSON , useMap, useMapEvents, ImageOverlay , MapContainer, TileLayer, Marker, Popup, Polygon } from 'react-leaflet'
import 'leaflet/dist/leaflet.css'

import { LocateControl } from "leaflet.locatecontrol"; 
import "leaflet.locatecontrol/dist/L.Control.Locate.css";


import './App.css'
import parkData from './vendors2.json';
import parkBoundary from './boundary.json';
import stallsData from './stalls.json';
import imageData from './images.json';

import MultiAttributeSearch  from './Search.jsx'


const stallsByNumber = Object.fromEntries(
  stallsData.map((stall) => [String(stall.stall), stall])
);

const imagesByStall = Object.fromEntries(
  imageData.map(img => [img.stall, img.url])
);

// Center of the Cupertino Memorial park 
const parkCenter = [37.324656, -122.044537]

// Bounds of the park to restrict panning and set initial view
const parkBounds = [
  [37.3230159, -122.0460203], // Southwest
  [37.3267599, -122.0415342]  // Northeast
];

// Entire world - we will use this to create a "hole" in the mask layer
const WORLD_BOUNDS = [
  [90, -180], [90, 180], [-90, 180], [-90, -180] // Covers the entire map
];

// Assuming a standard Polygon Feature
const boundaryCoords1 = parkBoundary.features.find(feature => feature.properties.stall === 'boundary').geometry.coordinates[0];

// Swap [lng, lat] to [lat, lng] for Leaflet
const boundaryCoords2 = boundaryCoords1.map(coord => [coord[1], coord[0]]);

/**
 * given the coordinates of a polygon, calculate the average of the latitudes and longitudes to find the center point.
 * @param {*} coordinates 
 * @returns 
 */
function getPolygonCenter(coordinates) {
  // coordinates is usually an array of arrays: [[lng, lat], [lng, lat], ...]
  // Note: GeoJSON puts the first and last point as the same to close the loop
  // We use .slice(0, -1) to remove the last point (which is a duplicate of the first)
  const points = coordinates[0].slice(0, -1); ; 
  
  const totalPoints = points.length;
  let totalLat = 0;
  let totalLng = 0;

  points.forEach(coord => {
    totalLng += coord[0];
    totalLat += coord[1];
  });

  // Return as [lat, lng] for Leaflet
  return [totalLat / totalPoints, totalLng / totalPoints];
};


// Shows the user's current location on the map with a button to trigger it. Uses the leaflet.locatecontrol plugin.
function MyLocateControl(props) {
  const map = useMap();

  useEffect(() => {
    // 1. Initialize the locate control with options
    const lc = new LocateControl({
      position: "topleft",
      strings: {
        title: "Show me where I am!"
      },
      ...props // Allow passing extra options via props
    }).addTo(map);

    // 2. Clean up when the component is unmounted
    return () => lc.remove();
  }, [map, props]);

  return null;
};

// This component creates a mask layer that covers the entire world except for the park area, effectively dimming everything outside the park.
function MaskLayer() {
  return (
    <Polygon 
      positions={[WORLD_BOUNDS, boundaryCoords2]} 
      pathOptions={{
        color: 'none',
        fillColor: 'black', // Choose 'gray' or any dark color
        fillOpacity: 0.5,   // Adjust for how "dimmed" you want the outside
      }}
    />
  );
}

// This component renders the vendor stalls as GeoJSON polygons and adds labels using custom divIcons.
const VendorStalls = forwardRef((props, ref) => {
  const [zoom, setZoom] = useState(18); // Default zoom
  // Detect if the device likely has a mouse (capable of hover)
  const hasMouse = typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches;

  const map = useMapEvents({
    zoomend: () => {
      setZoom(map.getZoom());
    },
  });

  const onEachFeature = (feature, layer) => {
    const stallNumber = String(feature.properties.stall);
    const stallEntry = stallsByNumber[stallNumber];
    const businessName = stallEntry?.business || '';
    const description = stallEntry?.description || '';

      if (businessName) {
      layer.bindPopup(`
        <div>
          <strong>Stall ${stallNumber}</strong>
          <div>${businessName}</div>
          ${description ? `<div style="white-space: pre-line; font-size: smaller;">${description}</div>` : ''}
        </div>
      `, {minWidth: 250});
      
      // If running on a pointer-capable device (mouse), open popup on hover
      if (hasMouse) {
        layer.on({
          mouseover: () => layer.openPopup(),
          mouseout: () => layer.closePopup(),
        });
      }
      }
  };



  return (
    <>
      <GeoJSON data={parkData}
        style={(feature) => {
          const imageUrl = imagesByStall[feature.properties.stall]
          return {
            fillColor:  'orange',
            fillOpacity: imageUrl? 0 : 0.7, // make it completely transparent for images

            stroke: !imageUrl, // Don't put the stroke if there is an image
            weight: 2,
            opacity: imageUrl? 0 : 1, // make it completely transparent for images
            color: 'white',
          }
        }}
        onEachFeature={onEachFeature}
        ref={ref} 
      />

    {/* 2. Draw the labels separately using React components */}
    {zoom >= 19.5 && parkData.features.filter(feature => !imagesByStall[feature.properties.stall]).map((feature, index) => {
      // You'll need a helper to get the center of the polygon coords
      const center = getPolygonCenter(feature.geometry.coordinates);
      const stallNumber = String(feature.properties.stall);
      const stallEntry = stallsByNumber[stallNumber];
      const businessName = stallEntry?.business || '';
      const description = stallEntry?.description || '';
      const labelText = zoom < 21.5 ? String(feature.properties.stall) 
        : String(feature.properties.stall) + ' ' + businessName;
      
      return (
        <Marker
          key={index}
          position={center}
          icon={L.divIcon({
            html: `<div class="stall-label-inner">${labelText}</div>`, 
            className: 'stall-label-container',
            iconSize: null,
            iconAnchor: null,
          })}
          eventHandlers={hasMouse ? {
            mouseover: (e) => e.target.openPopup(),
            mouseout: (e) => e.target.closePopup(),
          } : undefined}
        >
          {businessName && (
            <Popup minWidth={250}>
              <div>
                <strong>Stall {stallNumber}</strong>
                <div>{businessName}</div>
                {description && <div style={{ whiteSpace: 'pre-line', fontSize: 'smaller' }}>{description}</div>}
              </div>
            </Popup>
          )}
        </Marker>
      );
    })}

    {parkData.features.filter(feature => imagesByStall[feature.properties.stall]).map(feature => {
      const imageUrl = new URL(`./assets/${imagesByStall[feature.properties.stall]}`, import.meta.url).href;
      const bounds = L.geoJSON(feature).getBounds();
      return (
        <ImageOverlay url={imageUrl} bounds={bounds} interactive={true} />
      )
    })
      
    }
  </>
  )  
})

function App() {
  const geoJsonLayerRef = useRef(null);
  const paddedBounds =  L.latLngBounds(parkBounds).pad(0.10);
  return (
    <div className="map-container">
      <MapContainer center={parkCenter} 
        bounds={parkBounds}      // Fits the view to the park on load
        maxBounds={paddedBounds}   // Restricts panning outside this box
        maxBoundsViscosity={0} // Makes boundaries "solid"
        minZoom={16}             // Prevents zooming out to see the city
        zoom={18} 
        maxZoom={22} 
        zoomSnap={0.25}
        scrollWheelZoom={true}>
        <TileLayer
          maxZoom={22} maxNativeZoom={19} 
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        <MaskLayer />
        <VendorStalls ref={geoJsonLayerRef} />
        <MyLocateControl />

        <MultiAttributeSearch 
          geoJsonData={parkData} 
          stallsByNumber={stallsByNumber} 
          geoJsonLayerRef={geoJsonLayerRef} 
      />
      </MapContainer>
    </div>
  )
}

export default App
