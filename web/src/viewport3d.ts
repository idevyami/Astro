import * as THREE from "three";

export const MAX_MODEL_BYTES = 20 * 1024 * 1024; // 20 MB
export const MAX_MODEL_TRIANGLES = 250_000;

export type RigPreset = "quadcopter" | "rover" | "imu_gimbal" | "balancing_bot" | "robot_arm" | "hexapod";
export type LightingTheme = "studio" | "neon" | "daylight";

function createCarbonWeaveTexture(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext("2d");
  if (!ctx) return null;
  ctx.fillStyle = "#12151e";
  ctx.fillRect(0, 0, 64, 64);
  for (let y = 0; y < 64; y += 8) {
    for (let x = 0; x < 64; x += 8) {
      const alt = ((x + y) / 8) % 2 === 0;
      ctx.fillStyle = alt ? "#1d2230" : "#0e1118";
      ctx.fillRect(x, y, 7, 7);
      ctx.fillStyle = alt ? "rgba(148,163,184,0.12)" : "rgba(255,255,255,0.03)";
      ctx.fillRect(x, y, 7, 2);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 6);
  return tex;
}

function disposeHierarchy(root: THREE.Object3D) {
  const disposedMats = new Set<THREE.Material>();
  const disposedTex = new Set<THREE.Texture>();
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry && typeof mesh.geometry.dispose === "function") {
      mesh.geometry.dispose();
    }
    const handleMat = (m: THREE.Material | undefined) => {
      if (!m || disposedMats.has(m)) return;
      const std = m as THREE.MeshStandardMaterial;
      if (std.map && !disposedTex.has(std.map)) {
        std.map.dispose();
        disposedTex.add(std.map);
      }
      m.dispose();
      disposedMats.add(m);
    };
    if (Array.isArray(mesh.material)) {
      mesh.material.forEach(handleMat);
    } else if (mesh.material) {
      handleMat(mesh.material);
    }
  });
}

export class Viewport3D {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private rig: THREE.Group;
  private defaultRigGroup: THREE.Group;
  private customMeshGroup: THREE.Group | null = null;
  private rotors: { obj: THREE.Object3D; dir: number; axis?: "x" | "y" | "z" }[] = [];
  private activePreset: RigPreset = "quadcopter";
  private wireframeMode = false;
  private trailEnabled = true;
  private trailCount = 0;
  private trailAttr: THREE.BufferAttribute | null = null;
  private trailLine: THREE.Line | null = null;
  private tmpTipVec = new THREE.Vector3();
  private vectorsEnabled = true;
  private thrustArrow: THREE.ArrowHelper;
  private gravityArrow: THREE.ArrowHelper;
  private hemiLight: THREE.HemisphereLight;
  private keyLight: THREE.DirectionalLight;
  private rimLight: THREE.DirectionalLight;
  private warmFill: THREE.PointLight;
  private telemetrySpeed = 1.0;
  private targetSpeed = 1.0;
  private targetQuat = new THREE.Quaternion();
  private euler = new THREE.Euler(0, 0, 0, "ZYX");

  private radius = 4.6;
  private theta = 0.72;
  private phi = 1.02;
  private dragging = false;
  private lastX = 0;
  private lastY = 0;
  private disposed = false;

  private onMouseDown: (e: MouseEvent) => void;
  private onMouseUp: () => void;
  private onMouseMove: (e: MouseEvent) => void;
  private onWheel: (e: WheelEvent) => void;
  private onDblClick: () => void;
  private onResize: () => void;

  constructor(container: HTMLElement) {
    this.container = container;
    this.scene = new THREE.Scene();

    const w = Math.max(container.clientWidth, 100);
    const h = Math.max(container.clientHeight, 100);
    this.camera = new THREE.PerspectiveCamera(40, w / h, 0.1, 100);
    this.updateCamera();

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    container.appendChild(this.renderer.domElement);

    // Studio 3-point + hemisphere lighting
    this.hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x0f172a, 0.85);
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(0xffffff, 1.65);
    this.keyLight.position.set(4.5, 7, 4.5);
    this.scene.add(this.keyLight);

    this.rimLight = new THREE.DirectionalLight(0x3b82f6, 0.95);
    this.rimLight.position.set(-4.5, -1.5, -4);
    this.scene.add(this.rimLight);

    this.warmFill = new THREE.PointLight(0xf59e0b, 0.6, 12);
    this.warmFill.position.set(2.5, 1.5, -3.5);
    this.scene.add(this.warmFill);

    const grid = new THREE.GridHelper(6.5, 14, 0x26314a, 0x141824);
    grid.position.y = -1.2;
    this.scene.add(grid);

    // Studio Telemetry Horizon Calibration Ring
    const horizonMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.24 });
    const horizonOuter = new THREE.Mesh(new THREE.RingGeometry(1.72, 1.76, 64), horizonMat);
    horizonOuter.rotation.x = -Math.PI / 2;
    horizonOuter.position.y = -1.19;
    this.scene.add(horizonOuter);
    const horizonInner = new THREE.Mesh(
      new THREE.RingGeometry(1.18, 1.2, 48),
      new THREE.MeshBasicMaterial({ color: 0x60a5fa, transparent: true, opacity: 0.14 })
    );
    horizonInner.rotation.x = -Math.PI / 2;
    horizonInner.position.y = -1.19;
    this.scene.add(horizonInner);

    this.rig = new THREE.Group();
    this.defaultRigGroup = new THREE.Group();
    this.rig.add(this.defaultRigGroup);
    this.rig.add(new THREE.AxesHelper(1.55));
    // Body-frame Thrust / Up Normal Vector
    this.thrustArrow = new THREE.ArrowHelper(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 0), 1.65, 0x38bdf8, 0.24, 0.14);
    this.rig.add(this.thrustArrow);
    this.scene.add(this.rig);

    // World-frame Gravity Reference Vector
    this.gravityArrow = new THREE.ArrowHelper(new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, 0, 0), 1.35, 0xf59e0b, 0.22, 0.12);
    this.scene.add(this.gravityArrow);

    // Pre-allocated Zero-GC 3D Attitude Tip-Trail Ribbon (90 vertices)
    const trailGeo = new THREE.BufferGeometry();
    this.trailAttr = new THREE.BufferAttribute(new Float32Array(90 * 3), 3);
    trailGeo.setAttribute("position", this.trailAttr);
    trailGeo.setDrawRange(0, 0);
    const trailMat = new THREE.LineBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.72 });
    this.trailLine = new THREE.Line(trailGeo, trailMat);
    this.scene.add(this.trailLine);

    this.buildPresetRig("quadcopter");

    const dom = this.renderer.domElement;
    dom.style.cursor = "grab";
    this.onMouseDown = (e: MouseEvent) => {
      this.dragging = true;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      dom.style.cursor = "grabbing";
    };
    this.onMouseUp = () => {
      this.dragging = false;
      dom.style.cursor = "grab";
    };
    this.onMouseMove = (e: MouseEvent) => {
      if (!this.dragging) return;
      const dx = e.clientX - this.lastX;
      const dy = e.clientY - this.lastY;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      this.theta -= dx * 0.008;
      this.phi = Math.max(0.2, Math.min(Math.PI - 0.2, this.phi - dy * 0.008));
      this.updateCamera();
    };
    this.onWheel = (e: WheelEvent) => {
      e.preventDefault();
      this.radius = Math.max(2.5, Math.min(9.0, this.radius + e.deltaY * 0.004));
      this.updateCamera();
    };
    this.onDblClick = () => this.resetCamera();
    this.onResize = () => this.resize();

    dom.title = "Drag to orbit · Scroll to zoom · Double-click to reset camera";
    dom.addEventListener("mousedown", this.onMouseDown);
    window.addEventListener("mouseup", this.onMouseUp);
    window.addEventListener("mousemove", this.onMouseMove);
    dom.addEventListener("wheel", this.onWheel, { passive: false });
    dom.addEventListener("dblclick", this.onDblClick);
    window.addEventListener("resize", this.onResize);
  }

  public getRigPreset(): RigPreset {
    return this.activePreset;
  }

  public setRigPreset(preset: RigPreset) {
    this.activePreset = preset;
    this.disposeCustomMesh();
    this.defaultRigGroup.visible = true;
    this.buildPresetRig(preset);
    if (this.wireframeMode) this.applyWireframe(this.defaultRigGroup, true);
  }

  public setWireframe(enabled: boolean) {
    this.wireframeMode = enabled;
    this.applyWireframe(this.rig, enabled);
  }

  public setTrailEnabled(enabled: boolean) {
    this.trailEnabled = enabled;
    if (this.trailLine) this.trailLine.visible = enabled;
    if (!enabled) this.clearTrail();
  }

  public clearTrail() {
    this.trailCount = 0;
    this.trailLine?.geometry.setDrawRange(0, 0);
  }

  public setVectorsEnabled(enabled: boolean) {
    this.vectorsEnabled = enabled;
    this.thrustArrow.visible = enabled;
    this.gravityArrow.visible = enabled;
  }

  public setLightingTheme(theme: LightingTheme) {
    if (theme === "neon") {
      this.hemiLight.color.setHex(0x38bdf8);
      this.hemiLight.groundColor.setHex(0x1e1b4b);
      this.hemiLight.intensity = 0.7;
      this.keyLight.color.setHex(0xc084fc);
      this.keyLight.intensity = 1.45;
      this.rimLight.color.setHex(0x22d3ee);
      this.rimLight.intensity = 1.6;
      this.warmFill.color.setHex(0xf43f5e);
      this.warmFill.intensity = 1.35;
      this.renderer.toneMappingExposure = 1.24;
    } else if (theme === "daylight") {
      this.hemiLight.color.setHex(0xffffff);
      this.hemiLight.groundColor.setHex(0x334155);
      this.hemiLight.intensity = 1.25;
      this.keyLight.color.setHex(0xfffbeb);
      this.keyLight.intensity = 2.0;
      this.rimLight.color.setHex(0x93c5fd);
      this.rimLight.intensity = 0.85;
      this.warmFill.color.setHex(0xfde68a);
      this.warmFill.intensity = 0.5;
      this.renderer.toneMappingExposure = 1.28;
    } else {
      this.hemiLight.color.setHex(0xdbeafe);
      this.hemiLight.groundColor.setHex(0x0f172a);
      this.hemiLight.intensity = 0.85;
      this.keyLight.color.setHex(0xffffff);
      this.keyLight.intensity = 1.65;
      this.rimLight.color.setHex(0x3b82f6);
      this.rimLight.intensity = 0.95;
      this.warmFill.color.setHex(0xf59e0b);
      this.warmFill.intensity = 0.6;
      this.renderer.toneMappingExposure = 1.15;
    }
  }

  private applyWireframe(root: THREE.Object3D, enabled: boolean) {
    root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.material) return;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        if ("wireframe" in m) (m as THREE.MeshStandardMaterial).wireframe = enabled;
      }
    });
  }

  private buildPresetRig(preset: RigPreset) {
    disposeHierarchy(this.defaultRigGroup);
    this.defaultRigGroup.clear();
    this.rotors = [];

    const carbonTex = createCarbonWeaveTexture();
    const carbonMat = new THREE.MeshStandardMaterial({
      color: 0x222836,
      map: carbonTex || undefined,
      metalness: 0.45,
      roughness: 0.35,
    });
    const anodizedRed = new THREE.MeshStandardMaterial({
      color: 0xdc2626,
      metalness: 0.82,
      roughness: 0.24,
    });
    const anodizedBlue = new THREE.MeshStandardMaterial({
      color: 0x2563eb,
      metalness: 0.85,
      roughness: 0.22,
    });
    const copperMat = new THREE.MeshStandardMaterial({
      color: 0xd97706,
      metalness: 0.88,
      roughness: 0.28,
    });
    const titaniumMat = new THREE.MeshStandardMaterial({
      color: 0xdbe2ef,
      metalness: 0.92,
      roughness: 0.18,
    });
    const pcbMat = new THREE.MeshStandardMaterial({
      color: 0x0f2e24,
      metalness: 0.3,
      roughness: 0.42,
    });
    const icMat = new THREE.MeshStandardMaterial({
      color: 0x0b0e14,
      metalness: 0.3,
      roughness: 0.45,
    });
    const goldMat = new THREE.MeshStandardMaterial({
      color: 0xf4c542,
      metalness: 0.92,
      roughness: 0.22,
    });

    if (preset === "rover") {
      this.buildRoverRig(carbonMat, anodizedBlue, titaniumMat, goldMat, pcbMat, icMat, anodizedRed);
      return;
    }
    if (preset === "imu_gimbal") {
      this.buildImuGimbalRig(carbonMat, anodizedBlue, titaniumMat, goldMat, pcbMat, icMat, anodizedRed);
      return;
    }
    if (preset === "balancing_bot") {
      this.buildBalancingBotRig(carbonMat, anodizedBlue, titaniumMat, goldMat, pcbMat, icMat, anodizedRed);
      return;
    }
    if (preset === "robot_arm") {
      this.buildRobotArmRig(carbonMat, anodizedBlue, titaniumMat, goldMat, copperMat, icMat, anodizedRed);
      return;
    }
    if (preset === "hexapod") {
      this.buildHexapodRig(carbonMat, anodizedBlue, titaniumMat, goldMat, pcbMat, icMat, anodizedRed);
      return;
    }

    // === HIGH-DETAIL FPV QUADCOPTER / CARBON X-FRAME DRONE ===
    // Bottom & Top Carbon Plates
    const bottomPlate = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.055, 0.74), carbonMat);
    bottomPlate.position.y = -0.1;
    this.defaultRigGroup.add(bottomPlate);

    const topPlate = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.045, 0.62), carbonMat);
    topPlate.position.y = 0.24;
    this.defaultRigGroup.add(topPlate);

    // 4 Anodized Aluminum Standoffs
    for (const [sx, sz] of [
      [0.44, 0.24],
      [0.44, -0.24],
      [-0.44, 0.24],
      [-0.44, -0.24],
    ]) {
      const standoff = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.34, 12), anodizedRed);
      standoff.position.set(sx, 0.07, sz);
      this.defaultRigGroup.add(standoff);
    }

    // Flight Controller + 4-in-1 ESC Dual PCB Stack
    const escBoard = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.035, 0.56), pcbMat);
    escBoard.position.y = -0.02;
    this.defaultRigGroup.add(escBoard);

    const fcBoard = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.035, 0.52), pcbMat);
    fcBoard.position.y = 0.08;
    this.defaultRigGroup.add(fcBoard);

    const mcuChip = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.03, 0.18), icMat);
    mcuChip.position.set(0, 0.11, 0);
    this.defaultRigGroup.add(mcuChip);

    // 4S LiPo Battery Pack + Velcro Strap + Yellow XT60 Plug
    const lipoMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.25, roughness: 0.55 });
    const lipo = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.24, 0.38), lipoMat);
    lipo.position.set(-0.04, 0.38, 0);
    this.defaultRigGroup.add(lipo);

    const strap = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.27, 0.42), anodizedBlue);
    strap.position.set(-0.04, 0.37, 0);
    this.defaultRigGroup.add(strap);

    const xt60Mat = new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.4 });
    const xt60 = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.09, 0.12), xt60Mat);
    xt60.position.set(-0.48, 0.34, 0.12);
    this.defaultRigGroup.add(xt60);

    // Front FPV Camera Cage + Glass Lens + Nose Orientation Beacon
    const camBody = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.22, 0.24), icMat);
    camBody.position.set(0.56, 0.08, 0);
    this.defaultRigGroup.add(camBody);

    const lensBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.095, 0.12, 18), titaniumMat);
    lensBarrel.rotation.z = Math.PI / 2;
    lensBarrel.position.set(0.68, 0.08, 0);
    this.defaultRigGroup.add(lensBarrel);

    const glassMat = new THREE.MeshStandardMaterial({
      color: 0x0ea5e9,
      metalness: 0.95,
      roughness: 0.08,
      emissive: 0x0369a1,
      emissiveIntensity: 0.45,
    });
    const lensGlass = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.02, 18), glassMat);
    lensGlass.rotation.z = Math.PI / 2;
    lensGlass.position.set(0.74, 0.08, 0);
    this.defaultRigGroup.add(lensGlass);

    // Rear VTX Lollipop Antenna + GPS Puck
    const antStem = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.42, 8), icMat);
    antStem.rotation.z = 0.42;
    antStem.position.set(-0.62, 0.26, -0.14);
    this.defaultRigGroup.add(antStem);

    const antHead = new THREE.Mesh(new THREE.SphereGeometry(0.065, 14, 14), anodizedRed);
    antHead.position.set(-0.7, 0.44, -0.14);
    this.defaultRigGroup.add(antHead);

    // 4 Carbon Arms + Detailed 2207 BLDC Motors + 3-Blade Propellers + Nav LEDs
    const armSpecs: { x: number; z: number; dir: number; front: boolean }[] = [
      { x: 0.96, z: 0.96, dir: 1, front: true },
      { x: 0.96, z: -0.96, dir: -1, front: true },
      { x: -0.96, z: 0.96, dir: -1, front: false },
      { x: -0.96, z: -0.96, dir: 1, front: false },
    ];

    const bladeMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      metalness: 0.35,
      roughness: 0.25,
      transparent: true,
      opacity: 0.88,
    });
    const blurDiscMat = new THREE.MeshStandardMaterial({
      color: 0x93c5fd,
      transparent: true,
      opacity: 0.14,
      side: THREE.DoubleSide,
    });
    const frontLedMat = new THREE.MeshStandardMaterial({
      color: 0x34d399,
      emissive: 0x10b981,
      emissiveIntensity: 2.2,
    });
    const rearLedMat = new THREE.MeshStandardMaterial({
      color: 0xf43f5e,
      emissive: 0xe11d48,
      emissiveIntensity: 2.2,
    });

    for (const a of armSpecs) {
      const armLen = Math.hypot(a.x, a.z) * 1.02;
      const arm = new THREE.Mesh(new THREE.BoxGeometry(armLen, 0.06, 0.14), carbonMat);
      arm.position.set(a.x * 0.5, -0.07, a.z * 0.5);
      arm.rotation.y = Math.atan2(a.x, a.z) - Math.PI / 2;
      this.defaultRigGroup.add(arm);

      // Arm tip motor guard pad
      const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.22, 0.06, 18), carbonMat);
      pad.position.set(a.x, -0.07, a.z);
      this.defaultRigGroup.add(pad);

      // Navigation LED under each arm
      const led = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.025, 0.05), a.front ? frontLedMat : rearLedMat);
      led.position.set(a.x * 0.72, -0.11, a.z * 0.72);
      led.rotation.y = Math.atan2(a.x, a.z) - Math.PI / 2;
      this.defaultRigGroup.add(led);

      // Copper Stator Windings
      const stator = new THREE.Mesh(new THREE.CylinderGeometry(0.135, 0.135, 0.12, 16), copperMat);
      stator.position.set(a.x, 0.02, a.z);
      this.defaultRigGroup.add(stator);

      // Anodized Motor Bell Crown
      const bellTop = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.06, 20), anodizedBlue);
      bellTop.position.set(a.x, 0.09, a.z);
      this.defaultRigGroup.add(bellTop);

      const bellRing = new THREE.Mesh(new THREE.TorusGeometry(0.165, 0.018, 10, 24), titaniumMat);
      bellRing.rotation.x = Math.PI / 2;
      bellRing.position.set(a.x, 0.055, a.z);
      this.defaultRigGroup.add(bellRing);

      // Spinning 3-Blade Propeller Assembly
      const rotorGroup = new THREE.Group();
      rotorGroup.position.set(a.x, 0.145, a.z);

      const spinnerNut = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.11, 14), goldMat);
      spinnerNut.position.y = 0.05;
      rotorGroup.add(spinnerNut);

      for (let b = 0; b < 3; b++) {
        const bladePivot = new THREE.Group();
        bladePivot.rotation.y = (b * Math.PI * 2) / 3;
        const blade = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.012, 0.085), bladeMat);
        blade.position.set(0.24, 0.01, 0);
        blade.rotation.x = a.dir * 0.24; // Aerodynamic pitch
        bladePivot.add(blade);
        rotorGroup.add(bladePivot);
      }

      const blurDisc = new THREE.Mesh(new THREE.RingGeometry(0.08, 0.5, 28), blurDiscMat);
      blurDisc.rotation.x = -Math.PI / 2;
      blurDisc.position.y = 0.012;
      rotorGroup.add(blurDisc);

      this.defaultRigGroup.add(rotorGroup);
      this.rotors.push({ obj: rotorGroup, dir: a.dir });
    }
  }

  private buildRoverRig(
    carbonMat: THREE.Material,
    anodizedBlue: THREE.Material,
    titaniumMat: THREE.Material,
    goldMat: THREE.Material,
    pcbMat: THREE.Material,
    icMat: THREE.Material,
    anodizedRed: THREE.Material
  ) {
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x14171f, roughness: 0.85, metalness: 0.1 });
    const headlightMat = new THREE.MeshStandardMaterial({
      color: 0xfef08a,
      emissive: 0xfacc15,
      emissiveIntensity: 2.0,
    });

    // Main Chassis Deck
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.24, 1.05), carbonMat);
    body.position.y = 0.05;
    this.defaultRigGroup.add(body);

    const upperDeck = new THREE.Mesh(new THREE.BoxGeometry(1.32, 0.05, 0.88), anodizedBlue);
    upperDeck.position.y = 0.26;
    this.defaultRigGroup.add(upperDeck);

    // Controller PCB
    const pcb = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.04, 0.52), pcbMat);
    pcb.position.set(-0.22, 0.31, 0);
    this.defaultRigGroup.add(pcb);

    // Spinning 360° LiDAR Turret
    const lidarBase = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 0.16, 20), icMat);
    lidarBase.position.set(0.32, 0.36, 0);
    this.defaultRigGroup.add(lidarBase);

    const lidarHead = new THREE.Group();
    lidarHead.position.set(0.32, 0.48, 0);
    const lidarCap = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.21, 0.12, 20), anodizedRed);
    lidarHead.add(lidarCap);
    const lidarEye = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.06, 0.1), titaniumMat);
    lidarEye.position.set(0.19, 0, 0);
    lidarHead.add(lidarEye);
    this.defaultRigGroup.add(lidarHead);
    this.rotors.push({ obj: lidarHead, dir: 0.35 });

    // Front Headlights
    for (const z of [-0.32, 0.32]) {
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.08, 0.16), headlightMat);
      lamp.position.set(0.86, 0.08, z);
      this.defaultRigGroup.add(lamp);
    }

    // 4 Rugged Wheels with Gold Hubs
    for (const [wx, wz] of [
      [0.56, 0.68],
      [0.56, -0.68],
      [-0.56, 0.68],
      [-0.56, -0.68],
    ]) {
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.22, 24), tireMat);
      wheel.rotation.x = Math.PI / 2;
      wheel.position.set(wx, -0.06, wz);
      this.defaultRigGroup.add(wheel);

      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.24, 14), goldMat);
      hub.rotation.x = Math.PI / 2;
      hub.position.set(wx, -0.06, wz);
      this.defaultRigGroup.add(hub);
    }
  }

  private buildImuGimbalRig(
    carbonMat: THREE.Material,
    anodizedBlue: THREE.Material,
    titaniumMat: THREE.Material,
    goldMat: THREE.Material,
    pcbMat: THREE.Material,
    icMat: THREE.Material,
    anodizedRed: THREE.Material
  ) {
    // Outer precision aluminum gimbal rings
    const outerRing = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.045, 16, 48), titaniumMat);
    this.defaultRigGroup.add(outerRing);

    const innerRing = new THREE.Mesh(new THREE.TorusGeometry(0.92, 0.04, 16, 48), anodizedBlue);
    innerRing.rotation.y = Math.PI / 2;
    this.defaultRigGroup.add(innerRing);

    const eqRing = new THREE.Mesh(new THREE.TorusGeometry(1.04, 0.025, 12, 48), goldMat);
    eqRing.rotation.x = Math.PI / 2;
    this.defaultRigGroup.add(eqRing);

    // Central Precision IMU Module PCB
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.12, 0.88), carbonMat);
    this.defaultRigGroup.add(base);

    const pcb = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.05, 0.74), pcbMat);
    pcb.position.y = 0.08;
    this.defaultRigGroup.add(pcb);

    const chip = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.05, 0.28), icMat);
    chip.position.y = 0.12;
    this.defaultRigGroup.add(chip);

    // Forward Heading Arrow
    const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.34, 16), anodizedRed);
    arrow.rotation.z = -Math.PI / 2;
    arrow.position.set(0.66, 0.08, 0);
    this.defaultRigGroup.add(arrow);
  }

  private buildBalancingBotRig(
    carbonMat: THREE.Material,
    anodizedBlue: THREE.Material,
    titaniumMat: THREE.Material,
    goldMat: THREE.Material,
    pcbMat: THREE.Material,
    icMat: THREE.Material,
    anodizedRed: THREE.Material
  ) {
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x11151d, roughness: 0.85, metalness: 0.12 });
    const cyanGlow = new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0284c7, emissiveIntensity: 2.2 });

    // Lower, Mid & Upper Carbon Tiers + 4 Titanium Standoffs
    for (const [y, w, d, mat] of [
      [-0.36, 0.44, 0.92, carbonMat],
      [0.24, 0.42, 0.86, carbonMat],
      [0.76, 0.38, 0.82, anodizedBlue],
    ] as [number, number, number, THREE.Material][]) {
      const deck = new THREE.Mesh(new THREE.BoxGeometry(w, 0.055, d), mat);
      deck.position.y = y;
      this.defaultRigGroup.add(deck);
    }
    for (const [sx, sz] of [
      [0.16, 0.36],
      [0.16, -0.36],
      [-0.16, 0.36],
      [-0.16, -0.36],
    ]) {
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 1.12, 12), titaniumMat);
      rod.position.set(sx, 0.2, sz);
      this.defaultRigGroup.add(rod);
    }

    // Battery Pack on Mid Deck + Top ESP32/MPU6050 Stack
    const batt = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.22, 0.56), icMat);
    batt.position.set(0, 0.02, 0);
    this.defaultRigGroup.add(batt);
    const pcb = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.045, 0.62), pcbMat);
    pcb.position.set(0, 0.82, 0);
    this.defaultRigGroup.add(pcb);
    const shield = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.05, 0.22), titaniumMat);
    shield.position.set(0, 0.86, -0.1);
    this.defaultRigGroup.add(shield);

    // Front Ultrasonic Eyes + Glowing Status Bar
    for (const z of [-0.14, 0.14]) {
      const eye = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.08, 16), titaniumMat);
      eye.rotation.z = Math.PI / 2;
      eye.position.set(0.22, 0.54, z);
      this.defaultRigGroup.add(eye);
    }
    const ledBar = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.05, 0.54), cyanGlow);
    ledBar.position.set(0.22, 0.24, 0);
    this.defaultRigGroup.add(ledBar);

    // Dual Geared Motors + Large High-Grip Wheels with Spoked Gold/Red Rims
    const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 1.12, 16), anodizedRed);
    axle.rotation.x = Math.PI / 2;
    axle.position.set(0, -0.42, 0);
    this.defaultRigGroup.add(axle);

    for (const wz of [-0.64, 0.64]) {
      const wheelGroup = new THREE.Group();
      wheelGroup.position.set(0, -0.42, wz);
      const tire = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.18, 28), tireMat);
      tire.rotation.x = Math.PI / 2;
      wheelGroup.add(tire);
      const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.2, 16), goldMat);
      rim.rotation.x = Math.PI / 2;
      wheelGroup.add(rim);
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.07, 0.21), anodizedRed);
      wheelGroup.add(spoke);
      this.defaultRigGroup.add(wheelGroup);
      this.rotors.push({ obj: wheelGroup, dir: 0.45, axis: "z" });
    }
  }

  private buildRobotArmRig(
    carbonMat: THREE.Material,
    anodizedBlue: THREE.Material,
    titaniumMat: THREE.Material,
    goldMat: THREE.Material,
    copperMat: THREE.Material,
    icMat: THREE.Material,
    anodizedRed: THREE.Material
  ) {
    const laserGlow = new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0ea5e9, emissiveIntensity: 2.5 });

    // Heavy Pedestal Base
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.78, 0.22, 28), icMat);
    base.position.y = -0.78;
    this.defaultRigGroup.add(base);
    const baseRing = new THREE.Mesh(new THREE.TorusGeometry(0.64, 0.03, 12, 32), anodizedBlue);
    baseRing.rotation.x = Math.PI / 2;
    baseRing.position.y = -0.66;
    this.defaultRigGroup.add(baseRing);

    // Rotating Waist Turret + Upper Arm Assembly
    const turret = new THREE.Group();
    turret.position.y = -0.62;
    const waist = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.48, 0.28, 22), anodizedRed);
    waist.position.y = 0.14;
    turret.add(waist);

    // Shoulder Joint + Dual-Strut Carbon Lower Boom
    const shoulder = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.46, 18), copperMat);
    shoulder.rotation.x = Math.PI / 2;
    shoulder.position.set(0, 0.34, 0);
    turret.add(shoulder);

    for (const z of [-0.14, 0.14]) {
      const strut = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.96, 0.06), carbonMat);
      strut.position.set(0.22, 0.74, z);
      strut.rotation.z = -0.42;
      turret.add(strut);
    }

    // Elbow Servo + Forearm Boom
    const elbow = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.38, 16), goldMat);
    elbow.rotation.x = Math.PI / 2;
    elbow.position.set(0.42, 1.14, 0);
    turret.add(elbow);

    const forearm = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.14, 0.18), anodizedBlue);
    forearm.position.set(0.8, 1.2, 0);
    forearm.rotation.z = 0.14;
    turret.add(forearm);

    // Wrist Gimbal + Parallel Two-Finger Gripper + Glowing Sensor Ring
    const wrist = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.11, 0.2, 16), titaniumMat);
    wrist.rotation.z = Math.PI / 2;
    wrist.position.set(1.26, 1.26, 0);
    turret.add(wrist);

    const sensorRing = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.018, 10, 24), laserGlow);
    sensorRing.rotation.y = Math.PI / 2;
    sensorRing.position.set(1.36, 1.26, 0);
    turret.add(sensorRing);

    for (const z of [-0.09, 0.09]) {
      const finger = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.045, 0.035), titaniumMat);
      finger.position.set(1.48, 1.26, z);
      turret.add(finger);
    }

    this.defaultRigGroup.add(turret);
    this.rotors.push({ obj: turret, dir: 0.08, axis: "y" });
  }

  private buildHexapodRig(
    carbonMat: THREE.Material,
    anodizedBlue: THREE.Material,
    titaniumMat: THREE.Material,
    goldMat: THREE.Material,
    pcbMat: THREE.Material,
    icMat: THREE.Material,
    anodizedRed: THREE.Material
  ) {
    const beaconMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0ea5e9, emissiveIntensity: 2.3 });

    // Hexagonal Dual-Deck Carbon Body
    const lowerBody = new THREE.Mesh(new THREE.CylinderGeometry(0.76, 0.72, 0.08, 6), carbonMat);
    lowerBody.position.y = -0.06;
    this.defaultRigGroup.add(lowerBody);

    const upperBody = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.72, 0.07, 6), anodizedBlue);
    upperBody.position.y = 0.2;
    this.defaultRigGroup.add(upperBody);

    // Core Controller PCB + Spinning 360° Micro-LiDAR Dome
    const pcb = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.05, 18), pcbMat);
    pcb.position.y = 0.08;
    this.defaultRigGroup.add(pcb);

    const lidarBase = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.25, 0.14, 20), icMat);
    lidarBase.position.y = 0.3;
    this.defaultRigGroup.add(lidarBase);

    const lidarHead = new THREE.Group();
    lidarHead.position.y = 0.41;
    lidarHead.add(new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.1, 20), anodizedRed));
    const eye = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.05, 0.08), titaniumMat);
    eye.position.set(0.17, 0, 0);
    lidarHead.add(eye);
    this.defaultRigGroup.add(lidarHead);
    this.rotors.push({ obj: lidarHead, dir: 0.4, axis: "y" });

    // Underside Optical Flow / Status Ring
    const underGlow = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.024, 10, 24), beaconMat);
    underGlow.rotation.x = Math.PI / 2;
    underGlow.position.y = -0.12;
    this.defaultRigGroup.add(underGlow);

    // 6 Articulated Legs (Coxa -> Gold Knee Joint -> Femur -> Tibia Foot)
    for (let i = 0; i < 6; i++) {
      const angle = (i * Math.PI) / 3 + Math.PI / 6;
      const leg = new THREE.Group();
      leg.rotation.y = angle;

      const hip = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.16, 12), goldMat);
      hip.position.set(0.74, 0.06, 0);
      leg.add(hip);

      const femur = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.08, 0.09), carbonMat);
      femur.position.set(1.02, 0.18, 0);
      femur.rotation.z = 0.42;
      leg.add(femur);

      const knee = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.14, 12), anodizedRed);
      knee.rotation.x = Math.PI / 2;
      knee.position.set(1.26, 0.28, 0);
      leg.add(knee);

      const tibia = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.92, 0.08), titaniumMat);
      tibia.position.set(1.42, -0.16, 0);
      tibia.rotation.z = 0.28;
      leg.add(tibia);

      const foot = new THREE.Mesh(new THREE.SphereGeometry(0.065, 10, 10), icMat);
      foot.position.set(1.56, -0.6, 0);
      leg.add(foot);

      this.defaultRigGroup.add(leg);
    }
  }

  public resetCamera() {
    this.radius = 4.6;
    this.theta = 0.72;
    this.phi = 1.02;
    this.updateCamera();
  }

  public setTelemetrySpeed(value: number) {
    if (!Number.isFinite(value)) return;
    const mag = Math.abs(value);
    const norm = mag > 100 ? Math.min(1, mag / 1000) : Math.min(1, mag / 100);
    this.targetSpeed = 0.2 + norm * 2.8;
  }

  private updateCamera() {
    this.camera.position.set(
      this.radius * Math.sin(this.phi) * Math.cos(this.theta),
      this.radius * Math.cos(this.phi),
      this.radius * Math.sin(this.phi) * Math.sin(this.theta)
    );
    this.camera.lookAt(0, 0, 0);
  }

  public resize() {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    if (w <= 0 || h <= 0) return;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  public setQuaternion(w: number, x: number, y: number, z: number): {
    roll: number;
    pitch: number;
    yaw: number;
  } {
    if (
      !Number.isFinite(w) || !Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z) ||
      (w === 0 && x === 0 && y === 0 && z === 0)
    ) {
      this.targetQuat.set(0, 0, 0, 1);
    } else {
      this.targetQuat.set(x, z, -y, w).normalize();
    }
    this.euler.setFromQuaternion(this.targetQuat, "ZYX");
    const rad2deg = 180 / Math.PI;
    return {
      roll: this.euler.x * rad2deg,
      pitch: this.euler.z * rad2deg,
      yaw: this.euler.y * rad2deg,
    };
  }

  private disposeCustomMesh() {
    if (!this.customMeshGroup) return;
    disposeHierarchy(this.customMeshGroup);
    this.rig.remove(this.customMeshGroup);
    this.customMeshGroup = null;
  }

  public loadCustomModel(filename: string, buffer: ArrayBuffer): { ok: boolean; triangles: number; error?: string } {
    let geometry: THREE.BufferGeometry | null = null;
    try {
      if (buffer.byteLength === 0) {
        return { ok: false, triangles: 0, error: "3D model file is empty." };
      }
      if (buffer.byteLength > MAX_MODEL_BYTES) {
        return {
          ok: false,
          triangles: 0,
          error: `3D model exceeds maximum size (${(MAX_MODEL_BYTES / (1024 * 1024)).toFixed(0)} MB).`,
        };
      }
      const lower = filename.toLowerCase();
      if (lower.endsWith(".stl")) {
        geometry = parseStlGeometry(buffer);
      } else if (lower.endsWith(".obj")) {
        geometry = parseObjGeometry(new TextDecoder().decode(buffer));
      } else {
        return { ok: false, triangles: 0, error: "Unsupported format. Please load a .stl or .obj 3D chassis file." };
      }

      geometry.computeBoundingBox();
      const box = geometry.boundingBox;
      if (
        !box ||
        box.isEmpty() ||
        !Number.isFinite(box.min.x) ||
        !Number.isFinite(box.max.x) ||
        !Number.isFinite(box.min.y) ||
        !Number.isFinite(box.max.y) ||
        !Number.isFinite(box.min.z) ||
        !Number.isFinite(box.max.z)
      ) {
        geometry.dispose();
        geometry = null;
        return { ok: false, triangles: 0, error: "Empty or invalid 3D mesh geometry." };
      }
      const center = new THREE.Vector3();
      const size = new THREE.Vector3();
      box.getCenter(center);
      box.getSize(size);
      geometry.translate(-center.x, -center.y, -center.z);
      const maxDim = Math.max(size.x, size.y, size.z, 1e-4);
      const scale = 2.2 / maxDim;
      geometry.scale(scale, scale, scale);
      geometry.computeVertexNormals();

      this.disposeCustomMesh();
      const mat = new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        metalness: 0.45,
        roughness: 0.32,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(geometry, mat);
      const group = new THREE.Group();
      group.add(mesh);
      this.customMeshGroup = group;
      this.defaultRigGroup.visible = false;
      this.rig.add(group);
      const posAttr = geometry.getAttribute("position");
      geometry = null;
      return { ok: true, triangles: Math.floor((posAttr?.count || 0) / 3) };
    } catch (e) {
      geometry?.dispose();
      return { ok: false, triangles: 0, error: e instanceof Error ? e.message : String(e) };
    }
  }

  public resetDefaultRig() {
    this.disposeCustomMesh();
    this.defaultRigGroup.visible = true;
  }

  public render() {
    if (this.disposed) return;
    this.rig.quaternion.slerp(this.targetQuat, 0.35);
    this.telemetrySpeed += (this.targetSpeed - this.telemetrySpeed) * 0.12;
    for (const r of this.rotors) {
      const delta = 0.24 * this.telemetrySpeed * r.dir;
      if (r.axis === "z") r.obj.rotation.z -= delta;
      else if (r.axis === "x") r.obj.rotation.x += delta;
      else r.obj.rotation.y += delta;
    }
    if (this.trailEnabled && this.trailLine && this.trailAttr) {
      this.tmpTipVec.set(0, 0, 1.45).applyQuaternion(this.rig.quaternion);
      const arr = this.trailAttr.array as Float32Array;
      const maxPts = 90;
      if (this.trailCount < maxPts) {
        const off = this.trailCount * 3;
        arr[off] = this.tmpTipVec.x;
        arr[off + 1] = this.tmpTipVec.y;
        arr[off + 2] = this.tmpTipVec.z;
        this.trailCount++;
      } else {
        arr.copyWithin(0, 3);
        const off = (maxPts - 1) * 3;
        arr[off] = this.tmpTipVec.x;
        arr[off + 1] = this.tmpTipVec.y;
        arr[off + 2] = this.tmpTipVec.z;
      }
      this.trailAttr.needsUpdate = true;
      this.trailLine.geometry.setDrawRange(0, this.trailCount);
    }
    this.renderer.render(this.scene, this.camera);
  }

  public dispose() {
    if (this.disposed) return;
    this.disposed = true;
    const dom = this.renderer.domElement;
    dom.removeEventListener("mousedown", this.onMouseDown);
    window.removeEventListener("mouseup", this.onMouseUp);
    window.removeEventListener("mousemove", this.onMouseMove);
    dom.removeEventListener("wheel", this.onWheel);
    dom.removeEventListener("dblclick", this.onDblClick);
    window.removeEventListener("resize", this.onResize);

    this.disposeCustomMesh();
    disposeHierarchy(this.scene);
    this.rotors.length = 0;
    this.renderer.dispose();
    dom.remove();
  }
}

export function parseStlGeometry(buffer: ArrayBuffer): THREE.BufferGeometry {
  if (buffer.byteLength === 0) {
    throw new Error("Empty STL file.");
  }
  if (buffer.byteLength > MAX_MODEL_BYTES) {
    throw new Error(`STL file exceeds maximum size (${(MAX_MODEL_BYTES / (1024 * 1024)).toFixed(0)} MB).`);
  }
  const dv = new DataView(buffer);
  const isBinary =
    buffer.byteLength >= 84 && 84 + dv.getUint32(80, true) * 50 === buffer.byteLength;
  const positions: number[] = [];

  if (isBinary) {
    const count = dv.getUint32(80, true);
    if (count > MAX_MODEL_TRIANGLES) {
      throw new Error(`STL mesh exceeds triangle limit (${count.toLocaleString()} > ${MAX_MODEL_TRIANGLES.toLocaleString()}).`);
    }
    let offset = 84;
    for (let i = 0; i < count; i++) {
      offset += 12; // skip normal
      const x0 = dv.getFloat32(offset, true);
      const y0 = dv.getFloat32(offset + 4, true);
      const z0 = dv.getFloat32(offset + 8, true);
      const x1 = dv.getFloat32(offset + 12, true);
      const y1 = dv.getFloat32(offset + 16, true);
      const z1 = dv.getFloat32(offset + 20, true);
      const x2 = dv.getFloat32(offset + 24, true);
      const y2 = dv.getFloat32(offset + 28, true);
      const z2 = dv.getFloat32(offset + 32, true);
      offset += 38; // 36 bytes vertices + 2 bytes attribute
      if (
        Number.isFinite(x0) && Number.isFinite(y0) && Number.isFinite(z0) &&
        Number.isFinite(x1) && Number.isFinite(y1) && Number.isFinite(z1) &&
        Number.isFinite(x2) && Number.isFinite(y2) && Number.isFinite(z2)
      ) {
        positions.push(x0, y0, z0, x1, y1, z1, x2, y2, z2);
      }
    }
  } else {
    const text = new TextDecoder().decode(buffer);
    const regex = /vertex\s+([^\s]+)\s+([^\s]+)\s+([^\s]+)/gi;
    let m: RegExpExecArray | null;
    let triBuf: number[] = [];
    let triCount = 0;
    while ((m = regex.exec(text)) !== null) {
      const x = parseFloat(m[1]);
      const y = parseFloat(m[2]);
      const z = parseFloat(m[3]);
      triBuf.push(x, y, z);
      if (triBuf.length === 9) {
        if (triBuf.every((v) => Number.isFinite(v))) {
          triCount++;
          if (triCount > MAX_MODEL_TRIANGLES) {
            throw new Error(`ASCII STL exceeds triangle limit (${MAX_MODEL_TRIANGLES.toLocaleString()}).`);
          }
          positions.push(...triBuf);
        }
        triBuf = [];
      }
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  return geom;
}

export function parseObjGeometry(text: string): THREE.BufferGeometry {
  if (text.length === 0) {
    throw new Error("Empty OBJ file.");
  }
  if (text.length > MAX_MODEL_BYTES) {
    throw new Error(`OBJ file exceeds maximum size (${(MAX_MODEL_BYTES / (1024 * 1024)).toFixed(0)} MB).`);
  }
  const verts: [number, number, number][] = [];
  const positions: number[] = [];
  let triCount = 0;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith("v ")) {
      const parts = line.split(/\s+/);
      const x = parseFloat(parts[1]);
      const y = parseFloat(parts[2]);
      const z = parseFloat(parts[3]);
      if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
        verts.push([x, y, z]);
      }
    } else if (line.startsWith("f ")) {
      const idx = line
        .slice(2)
        .trim()
        .split(/\s+/)
        .map((tok) => {
          const n = parseInt(tok.split("/")[0], 10);
          if (Number.isNaN(n) || n === 0) return -1;
          return n < 0 ? verts.length + n : n - 1;
        })
        .filter((i) => i >= 0 && i < verts.length);
      for (let i = 1; i + 1 < idx.length; i++) {
        triCount++;
        if (triCount > MAX_MODEL_TRIANGLES) {
          throw new Error(`OBJ mesh exceeds triangle limit (${MAX_MODEL_TRIANGLES.toLocaleString()}).`);
        }
        const tri = [verts[idx[0]], verts[idx[i]], verts[idx[i + 1]]];
        for (const v of tri) positions.push(v[0], v[1], v[2]);
      }
    }
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  return geom;
}
