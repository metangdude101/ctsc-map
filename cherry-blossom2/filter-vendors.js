#!/usr/bin/env node

/**
 * Script to filter and normalize GeoJSON features from vendors.json
 * Filters features where properties.stall contains only numbers and dashes
 * Normalizes polygon coordinates to a rotated rectangle
 */

import { readFileSync, writeFileSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Default input file: src/vendors.json
const inputFile = process.argv[2] || path.join(__dirname, "src", "vendors.json");
// Optional output file; if not provided, output to stdout
const outputFile = process.argv[3] || null;

const parkCenter = [37.324656, -122.044537]

// Regex pattern to match stalls: single number or two numbers separated by dash
const stallPattern = /^\d+(-\d+)?$/;

// Number of decimal places to round coordinates to
const DECIMAL_PLACES = 9;

// Whether to normalize polygons to rectangles
const NORMALIZE_POLYGON = true;

// Latitude in radians for distortion correction
const latitudeRadians = (parkCenter[0] * Math.PI) / 180;
const cosLatitude = Math.cos(latitudeRadians);

/**
 * Check if a feature has a stall property that matches the numeric-dash pattern
 * @param {Object} feature - The GeoJSON feature to check
 * @returns {boolean} True if the stall property matches the pattern
 */
function isNumericOrDashStall(feature) {
  if (!feature || typeof feature !== "object") return false;
  const props = feature.properties;
  if (!props || typeof props.stall !== "string") return false;
  return stallPattern.test(props.stall);
}

/**
 * Get the list of stall numbers from a stall string
 * If single number, returns [stall]
 * If range like "32-35", returns ["32","33","34","35"]
 * @param {string} stall - The stall string
 * @returns {Array<string>} Array of stall numbers
 */
function getStallNumbers(stall) {
  if (stall.includes('-')) {
    const [start, end] = stall.split('-').map(Number);
    const nums = [];
    for (let i = start; i <= end; i++) {
      nums.push(i.toString());
    }
    return nums;
  } else {
    return [stall];
  }
}

/**
 * Calculate Euclidean distance between two points, accounting for latitude distortion
 * Points are in [longitude, latitude] format
 * @param {Array<number>} p1 - First point [lon, lat]
 * @param {Array<number>} p2 - Second point [lon, lat]
 * @returns {number} The distance between the points in degrees, corrected for latitude
 */
function distance(p1, p2) {
  const dx = (p2[0] - p1[0]) * cosLatitude; // longitude difference scaled by cos(latitude)
  const dy = p2[1] - p1[1]; // latitude difference
  return Math.sqrt(dx * dx + dy * dy);
}

/**
 * Calculate the angle of a vector in radians, accounting for latitude distortion
 * @param {Array<number>} vec - The vector [dlon, dlat]
 * @returns {number} The angle in radians
 */
function angle(vec) {
  // Scale longitude component by cosine of latitude
  const scaledVec = [vec[0] * cosLatitude, vec[1]];
  return Math.atan2(scaledVec[1], scaledVec[0]);
}

/**
 * Round a number to DECIMAL_PLACES decimal places
 * @param {number} n - The number to round
 * @returns {number} The rounded number
 */
function roundToDecimalPlaces(n) {
  return parseFloat(n.toFixed(DECIMAL_PLACES));
}

/**
 * Normalize a polygon ring to a rotated rectangle and return parameters
 * Assumes the ring has 5 points (closed polygon), takes first 4
 * Calculates center, finds largest side, computes length/width, and recreates as rectangle
 * @param {Array<Array<number>>} ring - The polygon ring coordinates
 * @returns {Object} Object with {coordinates: Array, cx: number, cy: number, theta: number, length: number, width: number}
 */
function normalizePolygon(ring) {
  // Assume ring has 5 points, first and last same
  const points = ring.slice(0, 4); // take first 4
  // Calculate center by averaging the 4 vertices
  let cx = 0, cy = 0;
  for (const p of points) {
    cx += p[0];
    cy += p[1];
  }
  cx /= 4;
  cy /= 4;
  // Calculate distances of the 4 sides
  const dists = [];
  for (let i = 0; i < 4; i++) {
    dists.push(distance(points[i], points[(i + 1) % 4]));
  }
  // Find the index of the largest side
  let maxIdx = 0;
  let maxDist = dists[0];
  for (let i = 1; i < 4; i++) {
    if (dists[i] > maxDist) {
      maxDist = dists[i];
      maxIdx = i;
    }
  }
  // Opposite side index (for rectangle, sides are parallel)
  const oppIdx = (maxIdx + 2) % 4;
  // Length: average of longest side and its opposite
  const length = (dists[maxIdx] + dists[oppIdx]) / 2;
  // Width: average of the other two sides
  const other1 = (maxIdx + 1) % 4;
  const other2 = (maxIdx + 3) % 4;
  const width = (dists[other1] + dists[other2]) / 2;
  // Angle of the largest side vector
  const vec = [points[(maxIdx + 1) % 4][0] - points[maxIdx][0], points[(maxIdx + 1) % 4][1] - points[maxIdx][1]];
  const theta = angle(vec);
  // Create new rectangle coordinates
  // Half extents
  const hl = length / 2;
  const hw = width / 2;
  // Local corners: bottom-left, bottom-right, top-right, top-left
  const localCorners = [
    [-hl, -hw],
    [hl, -hw],
    [hl, hw],
    [-hl, hw]
  ];
  // Rotate by theta and translate to center, accounting for latitude distortion
  const newRing = [];
  for (const lc of localCorners) {
    const x_rotated = lc[0] * Math.cos(theta) - lc[1] * Math.sin(theta);
    const y_rotated = lc[0] * Math.sin(theta) + lc[1] * Math.cos(theta);
    // Divide x by cosLatitude to convert from scaled distance back to longitude degrees
    const lon = x_rotated / cosLatitude + cx;
    const lat = y_rotated + cy;
    newRing.push([roundToDecimalPlaces(lon), roundToDecimalPlaces(lat)]);
  }
  // Close the polygon by adding the first point
  newRing.push(newRing[0]);
  return { coordinates: [newRing], cx, cy, theta, length, width };
}

/**
 * Handle a feature with a single stall number
 * @param {Object} feature - The GeoJSON feature
 * @param {Array} ring - The polygon ring coordinates
 * @param {number} bearing - The bearing of the polygon
 * @returns {Array<Object>} Array containing the feature
 */
function handleSingleStallFeature(feature, ring, bearing) {
  if (NORMALIZE_POLYGON) {
    const normalized = normalizePolygon(ring);
    feature.geometry.coordinates = normalized.coordinates;
  }
  return [feature];
}

/**
 * Find the index of the longest edge in a quadrilateral
 * @param {Array<Array<number>>} points - The 4 points of the polygon
 * @returns {number} The index of the longest edge
 */
function findLongestEdge(points) {
  const dists = [];
  for (let i = 0; i < 4; i++) {
    dists.push(distance(points[i], points[(i + 1) % 4]));
  }
  let maxIdx = 0;
  let maxDist = dists[0];
  for (let i = 1; i < 4; i++) {
    if (dists[i] > maxDist) {
      maxDist = dists[i];
      maxIdx = i;
    }
  }
  return maxIdx;
}

/**
 * Calculate bearing between two points using haversine formula
 * @param {Array<number>} p1 - First point [lon, lat] in degrees
 * @param {Array<number>} p2 - Second point [lon, lat] in degrees
 * @returns {number} The bearing in degrees (0-360)
 */
function haversineBearing(p1, p2) {
  const lon1 = (p1[0] * Math.PI) / 180; // convert to radians
  const lat1 = (p1[1] * Math.PI) / 180;
  const lon2 = (p2[0] * Math.PI) / 180;
  const lat2 = (p2[1] * Math.PI) / 180;
  
  const dLon = lon2 - lon1;
  
  // Haversine bearing formula
  const y = Math.sin(dLon) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  const bearing = Math.atan2(y, x);
  
  // Convert from radians to degrees and normalize to 0-360
  let bearingDegrees = (bearing * 180) / Math.PI;
  bearingDegrees = (bearingDegrees % 360 + 360) % 360;
  
  return bearingDegrees;
}

/**
 * Calculate the bearing of a polygon based on its longest edge
 * The bearing is the angle in degrees (0-360) of the longest side
 * aligned with the larger side of the polygon.
 * Adjusted to ensure text reads left-to-right or top-to-bottom.
 * Uses haversine formula to calculate geodetic bearing.
 * @param {Array<Array<number>>} ring - The polygon ring coordinates
 * @returns {number} The bearing in degrees (0-360)
 */
function calculateBearing(stall, ring) {
  const points = ring.slice(0, 4); // take first 4 points
  const maxIdx = findLongestEdge(points);
  const p1 = points[maxIdx];
  const p2 = points[(maxIdx + 1) % 4];
  
  // Calculate bearing using haversine formula
  let bearing = haversineBearing(p1, p2);
  
  // subtract 90 degree because for bearing 0 is pointing north, but for text-rotate 0 is left to right.
  bearing = (bearing - 90) % 360;

  // Ensure text reads left-to-right or top-to-bottom (not right-to-left or bottom-to-top)
  // If bearing is between 90 and 270 degrees, flip by 180 degrees
  if (bearing > 90 && bearing < 270) {
    bearing = (bearing + 180) % 360;
  }

  return Math.round(bearing * 1000) / 1000; // round to 3 decimal places
}

/**
 * Split a normalized polygon into multiple features for stall ranges
 * @param {Object} feature - The GeoJSON feature
 * @param {Object} normalized - The normalized polygon data
 * @param {Array<string>} stallNumbers - The stall numbers
 * @param {number} bearing - The bearing of the original polygon
 * @returns {Array<Object>} Array of split features
 */
function splitNormalizedPolygon(feature, normalized, stallNumbers, bearing) {
  const { cx, cy, theta, length, width } = normalized;
  const N = stallNumbers.length;
  const subLength = length / N;
  const hl = length / 2;
  const hw = width / 2;
  const features = [];
  for (let i = 0; i < N; i++) {
    const startX = -hl + i * subLength;
    const endX = -hl + (i + 1) * subLength;
    // Local corners for sub-rectangle
    const localCorners = [
      [startX, -hw],
      [endX, -hw],
      [endX, hw],
      [startX, hw]
    ];
    // Rotate and translate, accounting for latitude distortion
    const newRing = [];
    const corners = [];
    for (const lc of localCorners) {
      const x_rotated = lc[0] * Math.cos(theta) - lc[1] * Math.sin(theta);
      const y_rotated = lc[0] * Math.sin(theta) + lc[1] * Math.cos(theta);
      // Divide x by cosLatitude to convert from scaled distance back to longitude degrees
      const lon = x_rotated / cosLatitude + cx;
      const lat = y_rotated + cy;
      const rounded = [roundToDecimalPlaces(lon), roundToDecimalPlaces(lat)];
      newRing.push(rounded);
      corners.push(rounded);
    }
    newRing.push(corners[0]); // close with exact reference to first point
    // Create new feature with bearing
    const newFeature = {
      ...feature,
      properties: { ...feature.properties, stall: stallNumbers[i], bearing },
      geometry: { ...feature.geometry, coordinates: [newRing] }
    };
    features.push(newFeature);
  }
  return features;
}

/**
 * Split an original polygon into multiple features for stall ranges
 * @param {Object} feature - The GeoJSON feature
 * @param {Array<Array<number>>} points - The 4 points of the polygon
 * @param {Array<string>} stallNumbers - The stall numbers
 * @param {number} bearing - The bearing of the original polygon
 * @returns {Array<Object>} Array of split features
 */
function splitOriginalPolygon(feature, points, stallNumbers, bearing) {
  // Compare first edge (0-1) and second edge (1-2), choose the longer
  const dist01 = distance(points[0], points[1]);
  const dist12 = distance(points[1], points[2]);
  const maxIdx = dist01 > dist12 ? 0 : 1;
  const longStart = points[maxIdx];
  const longEnd = points[(maxIdx + 1) % 4];
  const oppStart = points[(maxIdx + 3) % 4];
  const oppEnd = points[(maxIdx + 2) % 4];
  const N = stallNumbers.length;
  const features = [];
  const gaps = feature.properties.gaps;

  // if gaps is configured give that fractional gap between every 2 stalls
  // but if there is odd nuumber combine the last 3 into one cluster

  const N1 = gaps ? N + (Math.trunc(N/2) - 1) * gaps : N;
  for (let i = 0; i < N; i++) {
    let i1 = i;
    if (gaps) {
        i1 = i + Math.trunc(i/2) * gaps;
        // special case if it is last stall and there is odd number of stalls, 
        // don't add a gap before the last one.
        if (i === N - 1 && N % 2 === 1) { i1  = i1 - gaps}
    }
    const t1 = i1 / N1;
    const t2 = (i1 + 1) / N1;
    const longP1 = [
      longStart[0] + t1 * (longEnd[0] - longStart[0]),
      longStart[1] + t1 * (longEnd[1] - longStart[1])
    ];
    const longP2 = [
      longStart[0] + t2 * (longEnd[0] - longStart[0]),
      longStart[1] + t2 * (longEnd[1] - longStart[1])
    ];
    const oppP1 = [
      oppStart[0] + t1 * (oppEnd[0] - oppStart[0]),
      oppStart[1] + t1 * (oppEnd[1] - oppStart[1])
    ];
    const oppP2 = [
      oppStart[0] + t2 * (oppEnd[0] - oppStart[0]),
      oppStart[1] + t2 * (oppEnd[1] - oppStart[1])
    ];
    const subRing = [
      [roundToDecimalPlaces(longP1[0]), roundToDecimalPlaces(longP1[1])],
      [roundToDecimalPlaces(longP2[0]), roundToDecimalPlaces(longP2[1])],
      [roundToDecimalPlaces(oppP2[0]), roundToDecimalPlaces(oppP2[1])],
      [roundToDecimalPlaces(oppP1[0]), roundToDecimalPlaces(oppP1[1])],
      [roundToDecimalPlaces(longP1[0]), roundToDecimalPlaces(longP1[1])]
    ];
    const newFeature = {
      ...feature,
      geometry: {
        ...feature.geometry,
        coordinates: [subRing]
      },
      properties: {
        ...feature.properties,
        stall: stallNumbers[i],
        bearing
      }
    };
    features.push(newFeature);
  }
  return features;
}

/**
 * Normalize a feature's geometry and split if stall is a range
 * @param {Object} feature - The GeoJSON feature
 * @returns {Array<Object>} Array of features with normalized and possibly split geometries
 */
function normalizeFeature(feature) {
  if (!feature.geometry || feature.geometry.type !== 'Polygon') {
    return [feature];
  }
  
  const ring = feature.geometry.coordinates[0];
  
  // Calculate bearing for all polygon features
  const bearing = calculateBearing(feature.properties.stall, ring);
  feature.properties = {
    ...feature.properties,
    bearing
  };
  
  // Only process numeric/dash stalls for splitting
  if (!isNumericOrDashStall(feature)) {
    return [feature];
  }
  
  const points = ring.slice(0, 4);
  const stallNumbers = getStallNumbers(feature.properties.stall);
  
  if (stallNumbers.length === 1) {
    return handleSingleStallFeature(feature, ring, bearing);
  }
  if (NORMALIZE_POLYGON) {
    const normalized = normalizePolygon(ring);
    feature.geometry.coordinates = normalized.coordinates;
    return splitNormalizedPolygon(feature, normalized, stallNumbers, bearing);
  } else {
    return splitOriginalPolygon(feature, points, stallNumbers, bearing);
  }
}

/**
 * Filter and normalize the GeoJSON features
 * @param {Object} geojson - The input GeoJSON object
 * @returns {Object} The filtered and normalized GeoJSON
 * @throws {Error} If the input is not a valid GeoJSON object
 */
function filterGeoJson(geojson) {
  if (!geojson || typeof geojson !== "object") {
    throw new Error("Invalid GeoJSON object.");
  }
  const features = Array.isArray(geojson.features) ? geojson.features : [];
  // Keep all features
  const filtered = features;
  // Normalize each feature and flatten the results
  const normalized = filtered.flatMap(normalizeFeature);
  return {
    ...geojson,
    features: normalized,
  };
}

/**
 * Main function to read, process, and output the GeoJSON
 */
function main() {
  try {
    const raw = readFileSync(inputFile, "utf8");
    const geojson = JSON.parse(raw);
    const processed = filterGeoJson(geojson);
    // Output with each feature on one line
    const output = `{
"type": "${processed.type}",
"name": "${processed.name}",
"crs": ${JSON.stringify(processed.crs)},
"xy_coordinate_resolution": ${processed.xy_coordinate_resolution},
"features": [
${processed.features.map(f => JSON.stringify(f)).join(',\n')}
]
}`;
    if (outputFile) {
      writeFileSync(outputFile, output, "utf8");
      console.log(`Filtered and normalized GeoJSON written to ${outputFile}`);
    } else {
      process.stdout.write(output);
    }
  } catch (error) {
    console.error("Error processing GeoJSON:", error.message);
    process.exit(1);
  }
}

main();
