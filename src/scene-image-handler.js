// Runs in the browser renderer context — no Node.js APIs.
// Depends on THREE being available as a global (loaded via script tag).
// Exposed as window.applyImageToScene and window.updateNormalScale.

(function () {
  // Cached scene reference so updateNormalScale can find the mesh without
  // needing a scene argument.
  let _scene = null;

  function _removePreviousPlane() {
    if (!_scene) return;
    const existing = _scene.children.find(c => c.name === 'userImagePlane');
    if (existing) {
      existing.geometry.dispose();
      if (existing.material.map)       existing.material.map.dispose();
      if (existing.material.normalMap) existing.material.normalMap.dispose();
      existing.material.dispose();
      _scene.remove(existing);
    }
  }

  function _getAspectRatio(dataURL) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload  = () => resolve(img.naturalWidth / img.naturalHeight);
      img.onerror = () => reject(new Error('Failed to read image dimensions'));
      img.src = dataURL;
    });
  }

  async function applyImageToScene(scene, originalDataURL, normalMapDataURL) {
    _scene = scene;
    _removePreviousPlane();

    const loader = new THREE.TextureLoader();

    const [diffuseTexture, normalTexture, aspectRatio] = await Promise.all([
      loader.loadAsync(originalDataURL),
      loader.loadAsync(normalMapDataURL),
      _getAspectRatio(originalDataURL),
    ]);

    const geometry = new THREE.PlaneGeometry(5 * aspectRatio, 5, 128, 128);

    // Texture settings from horses.json (bigHorse material).
    // Normal scale Y is negative to match the orientation used in that scene.
    // Normal maps from Marigold and MiDaS use OpenGL convention (Y-up).
    // No Y flip — DoubleSide confuses front-face normals so use FrontSide.
    const material = new THREE.MeshStandardMaterial({
      map:         diffuseTexture,
      normalMap:   normalTexture,
      normalScale: new THREE.Vector2(1.5, 1.5),
      roughness:   0.8,
      metalness:   0.0,
      side:        THREE.FrontSide,
      transparent: true,
      depthWrite:  true,
    });

    const mesh  = new THREE.Mesh(geometry, material);
    mesh.name   = 'userImagePlane';
    scene.add(mesh);
  }

  function updateNormalScale(value) {
    if (!_scene) return;
    const mesh = _scene.children.find(c => c.name === 'userImagePlane');
    if (mesh) {
      mesh.material.normalScale.set(value, value);
    }
  }

  window.applyImageToScene  = applyImageToScene;
  window.updateNormalScale  = updateNormalScale;
})();
