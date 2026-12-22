// The parts of three.js (https://threejs.org, MIT) that the party planet uses, as one script: web/app/three.js.
// To make it again: npm i three@0.188.0 esbuild@0.28.2 (anywhere), then in that folder
//   npx esbuild <here>/entry.js --bundle --minify --format=iife --global-name=THREE --legal-comments=none \
//     --banner:js="/*! three.js 0.188.0 (part of it) | Copyright 2010-2026 three.js authors | MIT License, https://threejs.org/license */" --outfile=<repo>/web/app/three.js
// (with NODE_PATH pointing at that folder's node_modules).
export {
  WebGLRenderer, Scene, PerspectiveCamera, Group, Mesh, Points, Sprite, InstancedMesh, BufferGeometry, BufferAttribute,
  Float32BufferAttribute, SphereGeometry, IcosahedronGeometry, CylinderGeometry, ConeGeometry, TorusGeometry, CircleGeometry, RingGeometry,
  BoxGeometry, CapsuleGeometry, LatheGeometry, PlaneGeometry, ExtrudeGeometry, Shape, MeshBasicMaterial,
  PointsMaterial, SpriteMaterial, ShaderMaterial, HemisphereLight, DirectionalLight, PointLight, Fog, Color, Vector2, Vector3, Quaternion, Matrix4,
  Object3D, CanvasTexture, LinearFilter, SRGBColorSpace, AdditiveBlending, DoubleSide,
  BackSide, PCFShadowMap, MeshStandardMaterial, PMREMGenerator, WebGLRenderTarget,
  WebGLArrayRenderTarget, DepthTexture, HalfFloatType, UnsignedByteType, UnsignedIntType, LinearMipmapLinearFilter, RepeatWrapping,
  InstancedBufferGeometry, InstancedBufferAttribute, Sphere, TubeGeometry, CatmullRomCurve3, Vector4, NoBlending,
  NoToneMapping, OrthographicCamera,
} from 'three';
