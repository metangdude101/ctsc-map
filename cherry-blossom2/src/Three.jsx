import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MercatorCoordinate } from 'maplibre-gl';
import { Text } from 'troika-three-text';

import { parkCenter, parkBounds, parkGeoJson } from './App.jsx';


function distance(coord1, coord2) {
  const dx = coord2.x - coord1.x;
  const dy = coord2.y - coord1.y;
  return Math.sqrt(dx * dx + dy * dy);
}


// configuration of the custom layer for a 3D model per the CustomLayerInterface
const custom3dLayer = {
  id: '3d-model',
  type: 'custom',
  renderingMode: '3d',

  loadModels() {
      


    // Collect all features with numeric stall numbers, which indicate vendor stalls
    const features = [];
    let count = 0;
    const maxStallCount = 1000; // Limit to 1 stall for testing
    parkGeoJson.features.forEach((feature) => {
      const stall = String(feature.properties.stall);
      if (!/^\d+$/.test(stall)) {
          return; // skip features without numeric stall numbers - vendor stalls are numeric
      } else if (count >= maxStallCount) {
          return; // limit to maxStallCount models for testing
      }
      features.push(feature);
      count++;
    })



    // Calculate the matrix transforms for each stall 
    const featureMatrices = [];

    
    /* 
    // grren wireframe boxes - useful for debugging the geographic transformation math
    features.forEach((feature, index) => {
      const stall = String(feature.properties.stall);
      // Get the coordinates of the polygon
      const coords = feature.geometry.coordinates[0].map(coord => MercatorCoordinate.fromLngLat(coord, 0)); 
      
      // Use the first coordinate to compute meter scale at this location
      const scaleUnitsPerMeter = coords[0].meterInMercatorCoordinateUnits();

      const height = 2 * scaleUnitsPerMeter; // Example height of the stall in Mercator units (e.g., 2 meters tall)

      // 1. Calculate side vectors
      const sideA = new THREE.Vector3().subVectors(coords[1], coords[0]);
      const sideB = new THREE.Vector3().subVectors(coords[3], coords[0]);

      // 2. Measure lengths (Width and Depth)
      const width = sideA.length();
      const depth = sideB.length();

      // 3. Find the center of the base
      const baseCenter = new THREE.Vector3(
          (coords[0].x + coords[2].x) / 2 - this.layerOrigin.x,
          (coords[0].y + coords[2].y) / 2 - this.layerOrigin.y,
          0
      );

      // 4. Calculate rotation angle around the Y axis
      const rotationZ = Math.atan2(sideA.y, sideA.x);

      // Create the box geometry
      const geometry = new THREE.BoxGeometry(width, depth, height);

      // Shift geometry up so the origin sits at the bottom-center face
      geometry.translate(0, 0, height/2);

      console.log('stall:', stall, 'width:', width, 'depth:', depth, 'height:', height, 
        'rotationZ (degrees):', rotationZ * (180 / Math.PI), "position:", baseCenter);
      // Combine into a mesh
      const material = new THREE.MeshBasicMaterial({ color: 0x007700, wireframe: true });
      const box = new THREE.Mesh(geometry, material);

      // Apply the calculated positioning coordinates
      box.position.copy(baseCenter);

      // Apply the calculated rotation angle
      box.rotation.z = rotationZ;
      //box.rotation.x = Math.PI / 2; // Rotate to match MapLibre's coordinate system
      box.rotation.order = 'ZYX'; // Rotate around Z first, then Y, then X - this ensures the bearing rotation is applied correctly without being affected by the X rotation

      this.scene.add(box);
    });
    */
    
    // The stall size in meters
    const stallSize = new THREE.Vector3(2, 2, 2.4);

    const margin = 0.1; // 10% margin around the stall


    // Loop through each vendor stall
    features.forEach((feature, index) => {
      const stall = String(feature.properties.stall);

      console.log(`Processing stall ${stall} at feature index ${index} geometry:`, feature.geometry);


      // Get the coordinates of the polygon
      const coords = feature.geometry.coordinates[0].map(coord => MercatorCoordinate.fromLngLat(coord, 0)); 
      
      // Use the first coordinate to compute meter scale at this location
      const scaleUnitsPerMeter = coords[0].meterInMercatorCoordinateUnits();

      // 1. Calculate side vectors
      const sideA = new THREE.Vector3().subVectors(coords[1], coords[0]);
      const sideB = new THREE.Vector3().subVectors(coords[3], coords[0]);

      // 2. Measure lengths (Width and Depth)
      const width = sideA.length();
      const depth = sideB.length();

      // 3. Find the center of the base
      const baseCenter = new THREE.Vector3(
          (coords[0].x + coords[2].x) / 2 - this.layerOrigin.x,
          (coords[0].y + coords[2].y) / 2 - this.layerOrigin.y,
          0
      );

      // 4. Calculate rotation angle around the Y axis
      const rotationZ = Math.atan2(sideA.y, sideA.x);



      console.log(`Placing stall ${stall} at local coordinates:`, baseCenter);
      const dummy = new THREE.Object3D();


      dummy.position.copy(baseCenter);

      

      const scaleFactor = .01;  // Somehow GLB files have a 100x scaling factor. Can't figure out why

      // The glb file stall has width = 2 and depth = 2 
      // scale it to reach the size of footpriint in the geojson, with some margin to prevent the stalls from toucihing each other
      // The glb file stall has height = 2.4.. Don't need to scale that- just convert to mercator units
      // Make sure to multiple every dimension by scaleFactor otherwise the stall will be 100x bigger
      dummy.scale.set(
        scaleFactor * width/stallSize.x * (1 - margin), 
        scaleFactor * scaleUnitsPerMeter, 
        scaleFactor * depth/stallSize.y * (1 - margin)
      ); 
  

      // Correct for coordinate axis mismatch (MapLibre Z points up but GLB files have Y up)
      dummy.rotation.x = Math.PI / 2; 
      dummy.rotation.y = rotationZ;
      console.log("Placing ", stall, " at ", dummy)
      

      dummy.updateMatrix(); 
      featureMatrices.push(dummy.matrix);

      // Initialize the Troika Text
      const roofText = new Text();
      roofText.text = feature.properties.stall + ' ' + feature.properties.business;
      //roofText.fontSize = 1;    
          // Center the text anchor points so it is easy to place

      roofText.color = '#000000'; // Set text color to black
          
      roofText.anchorX = 'center';
      roofText.anchorY = 'middle';
      
      // Set the position on the top of roof. Make it .1% higher than the stall height to prevent Z-fighting with the roof of the stall
      roofText.position.set(baseCenter.x, baseCenter.y, stallSize.z * 1.001 * scaleUnitsPerMeter); // Position it above the stall

      //roofText.rotation.x = Math.PI / 4; 
      //roofText.rotation.x = 0;
      roofText.rotation.z = rotationZ; // Need to add 180 otherwise text is upside down
      roofText.rotation.y = Math.PI; // Text become right-left if we don't do this,
      roofText.rotation.order = 'ZYX'; // Need to do the bearing rotation first - otherwise the y rotation messes up the z-rotation

      roofText.fontSize = .5 * scaleUnitsPerMeter; // Scale text to be .5 meter in height in the real world
      roofText.maxWidth = width * (1 - margin); // Wrap text to fit within the stall width
      roofText.textAlign = 'center'; // Center align the text


      // Always call sync to calculate text layouts
      roofText.sync();

      this.scene.add(roofText);
      

    })

    // --- GLTF LOADING & GEOGRAPHIC TRANSFORMATION LOGIC ---
    const loader = new GLTFLoader();

    loader.load('./src/assets/Stall3.glb', (gltf) => {

      // Collect all meshes from the GLB hierarchy
      // Even though the vendor stall is 1 object, if it has multiple materials/colors 
      // then each material group becomes a separate mesh in three.js, 
      // so we need to collect them all to create corresponding InstancedMesh 
      // We use InstanceMesh for efficiency. If there are a 100 vendor stalls, and each stall has 5 material groups
      // we will end up 5 InstanceMesh es, each with 100 instances - which is much more efficient than 500 separate Mesh objects
      const meshes = [];
      gltf.scene.traverse((child) => {
        console.log('Adding Child:', child);
        if (child.isMesh && child.geometry) {
          meshes.push(child);
        }
      });

      
      // Loop through each mesh in the GLB and create an InstancedMesh for this stall
      meshes.forEach((mesh) => {
        const instancedMesh = new THREE.InstancedMesh(mesh.geometry, mesh.material, features.length);


        // 1. Create a new Box3 instance
        const box = new THREE.Box3();
        // 2. Compute the bounding box for your mesh (or any Object3D)
        box.setFromObject( mesh );
        // Optionally get the size or center
        const size = new THREE.Vector3();
        box.getSize(size);
        console.log('Mesh Size:', size);  

        featureMatrices.forEach((matrix, index) => {
          instancedMesh.setMatrixAt(index, matrix);
        })  



        //const color = new THREE.Color();
        //color.setHex(0xFF0000); 
        //instancedMesh.setColorAt(count, color);

        
        // 4. Critical: Tell three.js to upload the new transforms and colors to the GPU
        //instancedMesh.instanceMatrix.needsUpdate = true;
        //instancedMesh.instanceColor.needsUpdate = true; // Required for colors to appear
        // Add this specific mesh layer to the map scene
        this.scene.add(instancedMesh);

      });
      
      
      this.map.triggerRepaint();
      this.loaded = true;
    })
  },

  onAdd(map, gl) {
    this.camera = new THREE.Camera();
    this.scene = new THREE.Scene();
    
    const light1Coord1 =  MercatorCoordinate.fromLngLat(parkBounds[0], 1000);
    const light2Coord2 =  MercatorCoordinate.fromLngLat(parkBounds[1], 1000);

    // create two three.js lights to illuminate the model
    const directionalLight = new THREE.DirectionalLight(0xffffff, 1);
    //directionalLight.position.set(0, -70, 100).normalize();
    directionalLight.position.set(light1Coord1.x, light1Coord1.y, light1Coord1.z).normalize(); // Position the light above the park area
    this.scene.add(directionalLight);

    const directionalLight2 = new THREE.DirectionalLight(0xffffff, 1);
    directionalLight2.position.set(light2Coord2.x, light2Coord2.y, light2Coord2.z).normalize(); // Position the light above the park area
     //directionalLight2.position.set(0, 70, 100).normalize();
    //directionalLight2.position.set(0.005, 0.005, -0.01);
    this.scene.add(directionalLight2);

    // 1. Create the Directional Light
    //const directionalLight3 = new THREE.DirectionalLight(0xffffff, 1.5); // Boost intensity if needed

    // 2. Position it relative to Mercator space
    // Instead of 100, use tiny fractions so it sits right above your models
    //directionalLight3.position.set(0.0, -0.00001, 0.00002).normalize(); 

    const ambientLight = new THREE.AmbientLight(0xffffff,0.9);
    this.scene.add(ambientLight);


    this.map = map;

    // use the MapLibre GL JS map canvas for three.js
    this.renderer = new THREE.WebGLRenderer({
      canvas: map.getCanvas(),
      context: gl,
      antialias: true,
      logarithmicDepthBuffer: true // Fixes Z-fighting/flickering at tiny Mercator scales
    });

    // We pick an arbitrary map origin point to serve as the local (0,0,0) center of our Three.js scene.
    // This prevents 32-bit floating point precision shaking/jittering on screen.
    this.layerOrigin = MercatorCoordinate.fromLngLat(parkCenter, 0);

    this.loadModels();

    // Prevent Three.js from wiping out native map graphics during render passes
    this.renderer.autoClear = false;
  },
  render(gl, args) {
    if (!this.loaded) return;


    const m = new THREE.Matrix4().fromArray(args.defaultProjectionData.mainMatrix);

    
    const l = new THREE.Matrix4()
      .makeTranslation(
        this.layerOrigin.x,
        this.layerOrigin.y,
        this.layerOrigin.z
      );

    
    const coordinateSystemCorrection = new THREE.Matrix4().makeScale(
      this.layerOrigin.meterInMercatorCoordinateUnits(),
      this.layerOrigin.meterInMercatorCoordinateUnits(),
      this.layerOrigin.meterInMercatorCoordinateUnits()
    );  
    
    const rotationCorrection = new THREE.Matrix4().makeRotationX(Math.PI / 2); // Rotate model to match MapLibre's coordinate system

    // 2. Combine the map projection matrix with our model transform matrix
    //this.camera.projectionMatrix = m.multiply(l).multiply(coordinateSystemCorrection);
    //this.camera.projectionMatrix = m.multiply(l).multiply(coordinateSystemCorrection).multiply(rotationCorrection);
    this.camera.projectionMatrix = m.multiply(l);


    // 3. Reset internal GL states and let Three.js draw the scene
    this.renderer.resetState();
    this.renderer.render(this.scene, this.camera);

    // 4. Repaint continuously to allow smooth exploration/animations
    this.map.triggerRepaint();
  }
};


export { custom3dLayer };
