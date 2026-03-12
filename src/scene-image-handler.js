// Runs in the browser renderer context — no Node.js APIs.
// Depends on THREE / GLTFLoader being available as globals (loaded via three-shim.js).
// Exposed as window.applyImageToScene, window.applyNormalMapToScene,
//            window.loadGLBToScene,  window.updateNormalScale.

(function () {
  let _scene = null;

  // ── Cleanup helpers ─────────────────────────────────────────────────────────

  function _removePreviousContent() {
    if (!_scene) return;

    const plane = _scene.children.find(c => c.name === 'userImagePlane');
    if (plane) {
      plane.geometry.dispose();
      if (plane.material.map)       plane.material.map.dispose();
      if (plane.material.normalMap) plane.material.normalMap.dispose();
      plane.material.dispose();
      _scene.remove(plane);
    }

    const glbGroup = _scene.children.find(c => c.name === 'userGLBGroup');
    if (glbGroup) {
      glbGroup.traverse(child => {
        if (child.geometry) child.geometry.dispose();
        if (child.material) {
          if (child.material.map)       child.material.map.dispose();
          if (child.material.normalMap) child.material.normalMap.dispose();
          child.material.dispose();
        }
      });
      _scene.remove(glbGroup);
    }
  }

  // ── Utilities ───────────────────────────────────────────────────────────────

  function _getAspectRatio(dataURL) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload  = () => resolve(img.naturalWidth / img.naturalHeight);
      img.onerror = () => reject(new Error('Failed to read image dimensions'));
      img.src = dataURL;
    });
  }

  // Convert a THREE.Texture's image to a data URL for sidebar preview.
  function _textureToDataURL(texture) {
    if (!texture || !texture.image) return null;
    try {
      const img = texture.image;
      const w = img.width  || img.naturalWidth  || 64;
      const h = img.height || img.naturalHeight || 64;
      const canvas = document.createElement('canvas');
      canvas.width  = w;
      canvas.height = h;
      canvas.getContext('2d').drawImage(img, 0, 0);
      return canvas.toDataURL();
    } catch (_) {
      return null;
    }
  }

  // 1×1 flat normal (128, 128, 255) — used as placeholder when no normal map exists.
  const FLAT_NORMAL_DATAURL = (function () {
    const c = document.createElement('canvas');
    c.width = c.height = 1;
    const ctx = c.getContext('2d');
    ctx.fillStyle = 'rgb(128,128,255)';
    ctx.fillRect(0, 0, 1, 1);
    return c.toDataURL();
  })();

  // ── Public API ──────────────────────────────────────────────────────────────

  async function applyImageToScene(scene, originalDataURL, normalMapDataURL) {
    _scene = scene;
    _removePreviousContent();

    const loader = new THREE.TextureLoader();

    const [diffuseTexture, normalTexture, aspectRatio] = await Promise.all([
      loader.loadAsync(originalDataURL),
      loader.loadAsync(normalMapDataURL || FLAT_NORMAL_DATAURL),
      _getAspectRatio(originalDataURL),
    ]);

    const geometry = new THREE.PlaneGeometry(5 * aspectRatio, 5, 128, 128);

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

  // Update only the normal map on an existing userImagePlane.
  async function applyNormalMapToScene(normalMapDataURL) {
    if (!_scene) return;
    const mesh = _scene.children.find(c => c.name === 'userImagePlane');
    if (!mesh) return;

    const loader        = new THREE.TextureLoader();
    const normalTexture = await loader.loadAsync(normalMapDataURL);

    if (mesh.material.normalMap) mesh.material.normalMap.dispose();
    mesh.material.normalMap    = normalTexture;
    mesh.material.needsUpdate  = true;
  }

  // Load a GLB from an ArrayBuffer, add it to the scene, and return preview data URLs.
  function loadGLBToScene(scene, arrayBuffer) {
    return new Promise((resolve, reject) => {
      _scene = scene;
      _removePreviousContent();

      const loader = new window.GLTFLoader();
      loader.parse(arrayBuffer, '', (gltf) => {
        const group  = gltf.scene;
        group.name   = 'userGLBGroup';
        scene.add(group);

        let diffuseDataURL    = null;
        let normalMapDataURL  = null;

        group.traverse(child => {
          if (child.isMesh && child.material) {
            if (!diffuseDataURL   && child.material.map)
              diffuseDataURL   = _textureToDataURL(child.material.map);
            if (!normalMapDataURL && child.material.normalMap)
              normalMapDataURL = _textureToDataURL(child.material.normalMap);
          }
        });

        resolve({ diffuseDataURL, normalMapDataURL });
      }, (err) => reject(err));
    });
  }

  function updateNormalScale(value) {
    if (!_scene) return;
    const mesh = _scene.children.find(c => c.name === 'userImagePlane');
    if (mesh) mesh.material.normalScale.set(value, value);
  }

  window.applyImageToScene     = applyImageToScene;
  window.applyNormalMapToScene = applyNormalMapToScene;
  window.loadGLBToScene        = loadGLBToScene;
  window.updateNormalScale     = updateNormalScale;
})();
