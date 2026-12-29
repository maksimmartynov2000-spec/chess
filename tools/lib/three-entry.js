// Только то, что нужно приложению: из этого файла собирается lib/three.js
export {
  WebGLRenderer, Scene, PerspectiveCamera, Color, FogExp2, Vector2, Vector3, Quaternion, Matrix4, Euler, Box3, Plane, Raycaster, Group, Mesh, InstancedMesh,
  BufferGeometry, BufferAttribute, Float32BufferAttribute, PlaneGeometry, BoxGeometry, CylinderGeometry, SphereGeometry, LatheGeometry, RingGeometry, CircleGeometry, TubeGeometry, CurvePath, CatmullRomCurve3,
  MeshStandardMaterial, MeshBasicMaterial, MeshLambertMaterial, ShaderMaterial, Points, PointsMaterial, Sprite, SpriteMaterial,
  DirectionalLight, PointLight, SpotLight, HemisphereLight, AmbientLight, PMREMGenerator,
  TextureLoader, CanvasTexture, DataTexture, SRGBColorSpace, NoColorSpace, LinearSRGBColorSpace, ObjectSpaceNormalMap, RepeatWrapping, ClampToEdgeWrapping, LinearFilter, LinearMipmapLinearFilter,
  ACESFilmicToneMapping, AgXToneMapping, NoToneMapping, PCFShadowMap, PCFSoftShadowMap, VSMShadowMap, BasicShadowMap, AdditiveBlending, NormalBlending, MultiplyBlending, DoubleSide, BackSide, FrontSide, StaticDrawUsage, DynamicDrawUsage, REVISION,
} from 'three';
export { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
