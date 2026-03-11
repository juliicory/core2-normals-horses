// Exposes Three.js as window.THREE for the non-module plain scripts loaded
// alongside this file. Must be loaded as type="module" so the ES-only
// three.module.min.js build can be imported.
import * as THREE from '../node_modules/three/build/three.module.min.js';
window.THREE = THREE;
