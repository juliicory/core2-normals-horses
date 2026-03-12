// Exposes Three.js as window.THREE for the non-module plain scripts loaded
// alongside this file. Must be loaded as type="module" so the ES-only
// three.module.min.js build can be imported.
import * as THREE from '../node_modules/three/build/three.module.min.js';
import { GLTFExporter } from '../node_modules/three/examples/jsm/exporters/GLTFExporter.js';
import { GLTFLoader }   from '../node_modules/three/examples/jsm/loaders/GLTFLoader.js';
window.THREE = THREE;
window.GLTFExporter = GLTFExporter;
window.GLTFLoader   = GLTFLoader;
