// three.js (https://threejs.org, MIT) as one module for the party planet: web/app/planet/lib/three.js, with the few add-ons it uses.
// To make it again: npm i three@0.188.0 esbuild@0.28.2 (anywhere), then in that folder
//   NODE_PATH=node_modules npx esbuild <repo>/tools/planet/three-entry.js --bundle --minify --format=esm --legal-comments=none \
//     --banner:js="/*! three.js 0.188.0 | Copyright 2010-2026 three.js authors | MIT License, https://threejs.org/license */" --outfile=<repo>/web/app/planet/lib/three.js
export * from 'three';
export { mergeGeometries, mergeVertices, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
export { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
export { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
export { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
export { gunzipSync } from 'three/addons/libs/fflate.module.js';
